import type { HolidayGreeting } from "@prisma/client"

import {
  ANNOUNCEMENT_TARGET_APPS,
  FIRST_GREETING_HOUR,
  formatDate,
  HOLIDAY_CONFIRM_DAYS,
  jobRunsAgainToday,
  LAST_GREETING_HOUR,
  nairobiDay,
  nairobiHour,
  opsAllows,
  renderAnnouncementTemplate,
  toDayIso,
  type NotificationAudience,
  type OutreachChannel,
} from "@workspace/ops-contracts"

import { getSupportEmail } from "@/lib/email/config"
import type { Notice, SendSummary } from "@/lib/notifications/send-once"
import { flagLaunchedAt } from "@/lib/platform-flags"
import { prisma } from "@/lib/prisma"
import { addDays, dayDate, daysBetween } from "@/lib/reports/period"
import { counted, lostMessages, SEND_FOR_MS, sendTwice } from "@/lib/reports/send-twice"

import { dateIsSure, HOLIDAY_FLAG, inboxOnly, loadHolidays, planHolidays } from "./holidays"
import { greetingPeople, stillHere } from "./people"

const REMIND_DAYS_AHEAD = 7

/** The same words for every message about this greeting this year: the ledger sends each at most once per person. */
const subjectOf = (row: Pick<HolidayGreeting, "holiday_key" | "year">) => `${row.holiday_key}:${row.year}`

const ledgerOf = (row: Pick<HolidayGreeting, "holiday_key" | "year">) => ({
  kind: "holiday_greeting",
  dedupe_key: { startsWith: `holiday_greeting:${subjectOf(row)}:` },
})

/**
 * Takes a greeting that is due today: planned, switched on, its date sure. From here nobody can edit, skip or confirm
 * it. Its entry in the announcement history is made in the same step, so there is exactly one, and it holds the
 * channels this greeting goes by. False when it isn't due, or another run has it.
 */
export async function claimHoliday(id: number, today: string): Promise<boolean> {
  const quiet = inboxOnly(await loadHolidays(today), today).has(id)
  return prisma.$transaction(async (tx) => {
    const { count } = await tx.holidayGreeting.updateMany({
      where: { id, status: "planned", enabled: true, date: dayDate(today) },
      data: { status: "sending", started_at: new Date() },
    })
    if (count === 0) return false
    const row = await tx.holidayGreeting.findUniqueOrThrow({ where: { id } })
    if (!dateIsSure(row)) {
      await tx.holidayGreeting.update({ where: { id }, data: { status: "planned", started_at: null } })
      return false
    }
    const email = !quiet && row.channels.includes("email")
    const broadcast = await tx.announcementBroadcast.create({
      data: {
        title: row.title,
        body: row.body,
        sent_by_clerk_id: "system",
        sent_by_email: "Automatic greeting",
        // Not "apps", or it would also show in the public feed, next to everyone's own inbox note.
        audience: "holiday",
        target_apps: ANNOUNCEMENT_TARGET_APPS.filter((app) => row.audiences.some((audience) => app.startsWith(audience))),
        channels: quiet ? ["in_app"] : row.channels,
        email_subject: email ? row.email_subject : null,
        email_body: email ? row.email_body : null,
        image_url: row.image_url,
        image_alt: row.image_alt,
        status: "sending",
      },
    })
    await tx.holidayGreeting.update({ where: { id }, data: { broadcast_id: broadcast.id } })
    return true
  })
}

/** What the ledger says reached people. `claimed` are in doubt: a run took them and hasn't said how it went. */
async function tally(row: HolidayGreeting) {
  const rows = await prisma.notificationSend.groupBy({ by: ["channel", "status"], where: ledgerOf(row), _count: { _all: true } })
  const count = (status: string, channel?: OutreachChannel) =>
    rows.reduce((sum, r) => sum + (r.status === status && (!channel || r.channel === channel) ? r._count._all : 0), 0)
  return {
    people: count("sent", "in_app") || count("sent", "email"),
    emails: count("sent", "email"),
    emailsFailed: count("failed", "email"),
    emailsClaimed: count("claimed", "email"),
    failed: count("failed"),
    claimed: count("claimed"),
  }
}

/** Messages on their last try. A failed one is given up: no run sends it any more. A claimed one is in doubt. */
async function lastTries(row: HolidayGreeting): Promise<Map<number, string>> {
  const { MAX_ATTEMPTS } = await import("@/lib/notifications/send-once")
  const rows = await prisma.notificationSend.findMany({
    where: { ...ledgerOf(row), status: { in: ["failed", "claimed"] }, attempts: { gte: MAX_ATTEMPTS } },
    select: { id: true, status: true },
  })
  return new Map(rows.map((r) => [r.id, r.status]))
}

/** Shows in the announcement history how it went. */
const recordCounts = (row: HolidayGreeting, counts: Awaited<ReturnType<typeof tally>>, status: "sending" | "sent" | "failed") =>
  prisma.announcementBroadcast.updateMany({
    where: { id: row.broadcast_id ?? -1 },
    data: { delivered_count: counts.people, email_sent_count: counts.emails, email_failed_count: counts.emailsFailed, status },
  })

type GreetingPicture = Pick<HolidayGreeting, "image_url" | "image_alt">

async function render(title: string, body: string, { image_url, image_alt }: GreetingPicture): Promise<string> {
  const [{ renderTemplate }, { HolidayGreeting }] = await Promise.all([import("@/lib/email/render-template"), import("@/lib/email/templates/HolidayGreeting")])
  return renderTemplate(HolidayGreeting, { title, body, image: image_url ? { url: image_url, alt: image_alt ?? "" } : undefined })
}

const PREVIEW_VARS = { firstName: "Jordan", orgName: "Acme Ads" }
/** The email as it would look, with a sample name. */
export const previewEmail = (row: Pick<HolidayGreeting, "title" | "email_body"> & GreetingPicture) =>
  render(renderAnnouncementTemplate(row.title, PREVIEW_VARS), renderAnnouncementTemplate(row.email_body ?? "", PREVIEW_VARS), row)

/** `later` is what the next run today sends by itself; `failed` is what somebody should know about now.
 * `retry` is whether another run today would still send something. */
type Result = { summary: SendSummary; failed: string[]; later: string[]; dayOver: boolean; retry: boolean }

/**
 * Sends a claimed greeting to everyone who hasn't had it. Safe to run again, or twice at once. It stops at midnight in
 * Nairobi and when the feature is switched off. Anything lost keeps it open, so another run that day sends the rest.
 */
export async function sendHoliday(id: number, { stopAt, clock = () => new Date() }: { stopAt: number; clock?: () => Date }): Promise<Result | null> {
  const row = await prisma.holidayGreeting.findUnique({ where: { id }, include: { broadcast: { select: { channels: true } } } })
  if (!row || row.status !== "sending") return null
  const day = toDayIso(row.date)
  const channels = (row.broadcast?.channels ?? row.channels) as OutreachChannel[]
  const began = await prisma.notificationSend.findMany({ where: ledgerOf(row), select: { audience: true, clerk_user_id: true }, distinct: ["audience", "clerk_user_id"] })
  const { people, unchecked } = await greetingPeople(
    row.audiences as NotificationAudience[],
    channels,
    new Set(began.map((b) => `${b.audience}:${b.clerk_user_id}`)),
  )

  // Before the first message, so a run that is killed still leaves behind how many people there were, with those held back.
  if (row.broadcast_id) await prisma.announcementBroadcast.update({ where: { id: row.broadcast_id }, data: { target_count: Math.max(people.length + unchecked, began.length) } })
  const before = await lastTries(row)

  const notices = people.map((person): Notice => {
    const fill = (text: string) => renderAnnouncementTemplate(text, { firstName: person.firstName, orgName: person.orgName })
    const message = { title: fill(row.title), body: fill(row.body) }
    return {
      kind: "holiday_greeting",
      subject: subjectOf(row),
      audience: person.audience,
      clerkUserId: person.clerkUserId,
      // As with any announcement, one that goes to phones is in the inbox too.
      inbox: channels.includes("in_app") || channels.includes("push") ? message : undefined,
      push: channels.includes("push") && !person.turnedOff.includes("push") ? { ...message, image: row.image_url ?? undefined } : undefined,
      email:
        channels.includes("email") && row.email_subject && row.email_body && !person.turnedOff.includes("email")
          ? { replyTo: getSupportEmail(), build: async () => ({ subject: fill(row.email_subject!), html: await render(message.title, fill(row.email_body!), row) }) }
          : undefined,
    }
  })
  const summary = await sendTwice(notices, {
    stopAt,
    recheck: async (chunk) => {
      if (nairobiDay(clock()) !== day || !(await flagLaunchedAt(HOLIDAY_FLAG))) return []
      const here = await stillHere(chunk)
      return chunk.filter((n) => here.has(`${n.audience}:${n.clerkUserId}`))
    },
  })
  const dayOver = nairobiDay(clock()) !== day
  const counts = await tally(row)
  const gaveUp = [...(await lastTries(row))].flatMap(([id, status]) => (status === "failed" && before.get(id) !== "failed" ? id : []))
  // Claimed before this run: an earlier one died during the last try. This run didn't send it, so `summary` doesn't count it.
  const died = gaveUp.filter((id) => before.has(id)).length
  const failedLast = Math.min(summary.failed, gaveUp.length - died)
  const given = failedLast + died
  const switchedOff = people.length > 0 && !(await flagLaunchedAt(HOLIDAY_FLAG))
  const named = (problems: string[]) => problems.map((problem) => `${row.name}: ${problem}`)
  const failed = named([
    ...lostMessages({ ...summary, failed: summary.failed - failedLast, notReached: 0 }),
    ...(given > 0 ? [`${counted(given, "message")} failed three times and won't be tried again`] : []),
    ...(unchecked > 0 ? [`${counted(unchecked, "person", "people")} left out because addresses couldn't be checked`] : []),
    // Cut short by the recheck, which counts nobody.
    ...(switchedOff ? ["switched off while sending"] : []),
    ...(dayOver ? ["stopped at midnight, and the rest isn't sent late"] : []),
  ])
  const later = named([
    ...lostMessages({ ...summary, failed: 0, emailsHeldNoUnsubscribeSecret: 0 }),
    ...(counts.claimed > 0 ? [`${counted(counts.claimed, "message")} unfinished`] : []),
  ])

  if (failed.length + later.length > 0) {
    // A run that overlapped may have called it done. Only losing something opens it again.
    const { count } = await prisma.holidayGreeting.updateMany({
      where: { id, status: failed.length > 0 ? { in: ["sending", "sent"] } : "sending" },
      data: { status: "sending", sent_at: null },
    })
    if (count > 0) await recordCounts(row, counts, "sending")
  } else {
    const nobody = people.length > 0 && counts.people === 0
    await recordCounts(row, counts, nobody ? "failed" : "sent")
    await prisma.holidayGreeting.updateMany({ where: { id, status: "sending" }, data: nobody ? { status: "failed" } : { status: "sent", sent_at: new Date() } })
    if (nobody) failed.push(`${row.name}: it reached nobody`)
  }
  const left = summary.failed - failedLast + summary.notReached + summary.emailsHeldNoUnsubscribeSecret + unchecked + counts.claimed
  return { summary, failed, later, dayOver, retry: left > 0 && !dayOver && !switchedOff }
}

/** Closes what an earlier day left open, and says what is known about it: that day's run was cut off and told nobody. */
async function closeEarlierDays(today: string): Promise<string[]> {
  const told: string[] = []
  for (const row of await prisma.holidayGreeting.findMany({ where: { status: "sending", date: { lt: dayDate(today) } }, include: { broadcast: { select: { channels: true, target_count: true } } } })) {
    const counts = await tally(row)
    const status = counts.people > 0 ? "sent" : "failed"
    const { count } = await prisma.holidayGreeting.updateMany({ where: { id: row.id, status: "sending" }, data: { status, sent_at: counts.people > 0 ? new Date() : null } })
    if (count === 0) continue
    // Nobody will find out any more how the ones in doubt went.
    await recordCounts(row, { ...counts, emailsFailed: counts.emailsFailed + counts.emailsClaimed }, status)
    const day = toDayIso(row.date)
    const lost = counts.failed + counts.claimed
    const reached = [
      `It reached ${counts.people} of ${counted(Math.max(row.broadcast?.target_count ?? 0, counts.people), "person", "people")}`,
      ...(row.broadcast?.channels.includes("email") ? [`${counts.emails} by email`] : []),
      ...(lost > 0 ? [`${counted(lost, "message")} failed`] : []),
    ].join(", ")
    told.push(`${row.name}: not finished ${daysBetween(day, today) === 1 ? "yesterday" : `on ${formatDate(day)}`}. ${counts.people > 0 ? reached : "It reached nobody"}`)
  }
  return told
}

/* ---- Reminders ---- */

/** Tells ops to confirm a date, by phone (whoever may open Announcements) and in the shared inbox. Throws if the email fails. */
async function remindOps(row: HolidayGreeting, today: string): Promise<void> {
  const day = toDayIso(row.date)
  const left = daysBetween(today, day)
  const when = left > 1 ? `in ${left} days` : left === 1 ? "tomorrow" : left === 0 ? "today" : "already past"
  const title = `Confirm the date of ${row.name}`
  const body = `${row.name} is expected ${when}, on ${formatDate(day)}. The greeting won't go out until someone confirms the date in Announcements, under Holidays.${left === 0 ? " Confirming today sends it at once." : ""}`
  const [{ sendAdminEmail }, { renderTemplate }, { MoneyUpdate }, { notifyOpsStaffAlert }, { loadOpsStaff }] = await Promise.all([
    import("@/lib/email/send-email"),
    import("@/lib/email/render-template"),
    import("@/lib/email/templates/MoneyUpdate"),
    import("@/lib/push/ops-alerts"),
    import("@/lib/ops-staff"),
  ])
  await sendAdminEmail(title, await renderTemplate(MoneyUpdate, { title, body }), "system")
  try {
    const staff = ((await loadOpsStaff()) ?? []).filter((person) => opsAllows(person, ["announcements"]))
    // The type only picks a label and a link, and both are given here.
    await notifyOpsStaffAlert({
      type: "campaign_submission", entityId: row.id, submitterName: row.name, title, body,
      href: "/(ops)/announcements?view=holidays", onlyUserIds: staff.map((person) => person.userId),
    })
  } catch (error) {
    console.error("[holidays] Reminder emailed, but no phone alert:", error)
  }
}

/** Once in the week before, once the day before and once on the day. Stamped first, so two runs can't both remind. */
async function sendReminders(now: Date): Promise<{ reminded: number; failed: string[] }> {
  const today = nairobiDay(now)
  const startOfToday = new Date(`${today}T00:00:00+03:00`)
  const rows = await prisma.holidayGreeting.findMany({
    where: { status: "planned", enabled: true, date_confirmed_at: null, date: { gte: dayDate(today), lte: dayDate(addDays(today, REMIND_DAYS_AHEAD)) } },
    orderBy: { date: "asc" },
  })
  let reminded = 0
  const failed: string[] = []
  for (const row of rows) {
    if (dateIsSure(row)) continue
    const left = daysBetween(today, toDayIso(row.date))
    const stamp = left <= 1 ? "reminded_day_at" : "reminded_week_at"
    // On the day itself, yesterday's reminder doesn't count.
    const due = left === 0 ? { OR: [{ [stamp]: null }, { [stamp]: { lt: startOfToday } }] } : { [stamp]: null }
    const { count } = await prisma.holidayGreeting.updateMany({
      where: { id: row.id, ...due, date_confirmed_at: null, status: "planned", enabled: true },
      data: { [stamp]: now },
    })
    if (count === 0) continue
    try {
      await remindOps(row, today)
      reminded += 1
    } catch (error) {
      console.error(`[holidays] Reminder for ${row.name} failed:`, error)
      await prisma.holidayGreeting.updateMany({ where: { id: row.id }, data: { [stamp]: null } })
      failed.push(`${row.name}: the reminder to confirm the date`)
    }
  }
  return { reminded, failed }
}

/** Greetings that could be confirmed until yesterday, and weren't. */
async function missedUnconfirmed(today: string): Promise<string[]> {
  const rows = await prisma.holidayGreeting.findMany({
    where: { status: "planned", enabled: true, date_confirmed_at: null, date: dayDate(addDays(today, -HOLIDAY_CONFIRM_DAYS - 1)) },
  })
  return rows.filter((row) => !dateIsSure(row)).map((row) => `${row.name}: nobody confirmed the date, so no greeting went out`)
}

/**
 * Greetings of the last few days, and of today once it is too late, that no run started. Each is told once. Nothing was
 * due before greetings were first switched on, or after that day's last run.
 */
async function neverStarted(now: Date, launched: Date): Promise<string[]> {
  const today = nairobiDay(now)
  const launchDay = nairobiDay(launched)
  const firstDay = jobRunsAgainToday("holiday_greetings", launched) ? launchDay : addDays(launchDay, 1)
  const told: string[] = []
  const rows = await prisma.holidayGreeting.findMany({
    where: { status: "planned", enabled: true, date: { gte: dayDate(addDays(today, -HOLIDAY_CONFIRM_DAYS)), lte: dayDate(today) } },
    orderBy: [{ date: "asc" }, { id: "asc" }],
  })
  for (const row of rows) {
    const day = toDayIso(row.date)
    if (!dateIsSure(row) || (day === today ? nairobiHour(now) < LAST_GREETING_HOUR : day < firstDay)) continue
    // A reminder is never stamped after the greeting's own day, so the next midnight there means it was told.
    const toldStamp = new Date(`${addDays(day, 1)}T00:00:00+03:00`)
    const { count } = await prisma.holidayGreeting.updateMany({
      where: { id: row.id, status: "planned", date: row.date, OR: [{ reminded_day_at: null }, { reminded_day_at: { lt: toldStamp } }] },
      data: { reminded_day_at: toldStamp },
    })
    if (count === 0) continue
    // It may have been switched on only after the last run, which the row doesn't show.
    told.push(day === today ? `${row.name}: not sent, as it is too late in the day to start` : `${row.name}: it was switched on for ${formatDate(day)} but never started, so nobody was greeted`)
  }
  return told
}

/* ---- The job ---- */

/**
 * Plans the coming holidays, reminds ops about dates to confirm, and sends today's greetings. Only today's: a missed
 * day is never sent late, and switching the feature on sends nothing from before. It runs several times a day, and a
 * later run sends only what is left.
 */
export async function runHolidayGreetings(clock: () => Date = () => new Date()) {
  const stopAt = Date.now() + SEND_FOR_MS
  const now = clock()
  const today = nairobiDay(now)
  const failedSteps = await closeEarlierDays(today)
  const launched = await flagLaunchedAt(HOLIDAY_FLAG)
  if (!launched) return { off: true as const, ...(failedSteps.length > 0 ? { failedSteps } : {}) }
  await planHolidays(today)

  for (const row of await prisma.holidayGreeting.findMany({ where: { status: "planned", enabled: true, date: dayDate(today) }, orderBy: { id: "asc" } })) {
    // Someone ran it by hand in the night. The morning run starts them.
    if (nairobiHour(now) < FIRST_GREETING_HOUR) continue
    if (nairobiHour(now) < LAST_GREETING_HOUR) await claimHoliday(row.id, today)
  }
  const sent: string[] = []
  const later: string[] = []
  const due = await prisma.holidayGreeting.findMany({ where: { status: "sending", date: dayDate(today) }, orderBy: { id: "asc" }, include: { broadcast: { select: { channels: true } } } })
  // Emails take the longest, so the greetings without any go first.
  const slow = (row: (typeof due)[number]) => Number(row.broadcast?.channels.includes("email") ?? false)
  for (const row of due.sort((a, b) => slow(a) - slow(b))) {
    try {
      const result = await sendHoliday(row.id, { stopAt, clock })
      if (!result) continue
      const { inbox, push, email } = result.summary
      sent.push(`${row.name}: ${inbox} inbox, ${push} phone, ${email} email`)
      failedSteps.push(...result.failed)
      later.push(...result.later)
    } catch (error) {
      console.error(`[holidays] ${row.name} failed:`, error)
      failedSteps.push(row.name)
    }
  }

  const reminders = await sendReminders(now)
  const missed = await missedUnconfirmed(today)
  // Last, as it marks them as told: if anything above fails, the next run still tells.
  failedSteps.push(...(await neverStarted(now, launched)))
  // Another run today sends the rest, so the team hears about it only when there is none.
  const again = jobRunsAgainToday("holiday_greetings", now)
  return {
    sent,
    reminded: reminders.reminded,
    ...(missed.length > 0 ? { missed } : {}),
    ...(again && later.length > 0 ? { leftForLaterToday: later } : {}),
    failedSteps: [...failedSteps, ...(again ? [] : later), ...reminders.failed],
  }
}

/** Finishes a greeting that started when ops confirmed today. Nobody is watching a job, so losses are emailed to the team. */
export async function sendConfirmedHoliday(id: number): Promise<void> {
  let problems: string[]
  let retry = true
  const again = jobRunsAgainToday("holiday_greetings", new Date())
  try {
    const result = await sendHoliday(id, { stopAt: Date.now() + SEND_FOR_MS })
    problems = result ? [...result.failed, ...(again ? [] : result.later)] : []
    retry = result?.retry ?? true
  } catch (error) {
    console.error(`[holidays] #${id} failed:`, error)
    problems = [error instanceof Error ? error.message : String(error)]
  }
  if (problems.length === 0) return
  try {
    const [{ sendAdminEmail }, { renderTemplate }, { MoneyUpdate }] = await Promise.all([
      import("@/lib/email/send-email"),
      import("@/lib/email/render-template"),
      import("@/lib/email/templates/MoneyUpdate"),
    ])
    const title = "Some holiday greetings didn't go out"
    const next = again ? "The next run today tries the rest again" : "Run Holiday greetings again today from Settings → Health to send the rest"
    const body = `${problems.join(". ").slice(0, 500)}.${retry ? ` ${next}. Nobody gets it twice.` : ""}`
    await sendAdminEmail(title, await renderTemplate(MoneyUpdate, { title, body }), "system")
  } catch (error) {
    console.error("[holidays] Couldn't email the team:", error)
  }
}
