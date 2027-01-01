import type { HolidayGreeting } from "@prisma/client"

import {
  ANNOUNCEMENT_TARGET_APPS,
  formatDate,
  nairobiDay,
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
        status: "sending",
      },
    })
    await tx.holidayGreeting.update({ where: { id }, data: { broadcast_id: broadcast.id } })
    return true
  })
}

/** Counts from the ledger what reached people, for the announcement history. `done` closes it. */
async function recordResult(row: HolidayGreeting, done: boolean, people?: number): Promise<void> {
  const rows = await prisma.notificationSend.groupBy({ by: ["channel", "status"], where: ledgerOf(row), _count: { _all: true } })
  const count = (channel: OutreachChannel, status: string) => rows.find((r) => r.channel === channel && r.status === status)?._count._all ?? 0
  const reached = count("in_app", "sent") || count("email", "sent")
  if (row.broadcast_id) {
    const target = people === undefined ? {} : { target_count: Math.max(people, reached) }
    await prisma.announcementBroadcast.update({
      where: { id: row.broadcast_id },
      data: {
        ...target,
        delivered_count: reached,
        email_sent_count: count("email", "sent"),
        email_failed_count: count("email", "failed"),
        status: !done ? "sending" : reached === 0 && (rows.length > 0 || (people ?? 0) > 0) ? "failed" : "sent",
      },
    })
  }
  await prisma.holidayGreeting.updateMany({
    where: { id: row.id, status: { in: ["sending", "sent"] } },
    data: done ? { status: "sent", sent_at: new Date() } : { status: "sending" },
  })
}

async function render(title: string, body: string): Promise<string> {
  const [{ renderTemplate }, { HolidayGreeting }] = await Promise.all([import("@/lib/email/render-template"), import("@/lib/email/templates/HolidayGreeting")])
  return renderTemplate(HolidayGreeting, { title, body })
}

const PREVIEW_VARS = { firstName: "Jordan", orgName: "Acme Ads" }
/** The email as it would look, with a sample name. */
export const previewEmail = (row: Pick<HolidayGreeting, "title" | "email_body">) =>
  render(renderAnnouncementTemplate(row.title, PREVIEW_VARS), renderAnnouncementTemplate(row.email_body ?? "", PREVIEW_VARS))

type Result = { summary: SendSummary; failed: string[] }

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
      push: channels.includes("push") && !person.turnedOff.includes("push") ? message : undefined,
      email:
        channels.includes("email") && row.email_subject && row.email_body && !person.turnedOff.includes("email")
          ? { replyTo: getSupportEmail(), build: async () => ({ subject: fill(row.email_subject!), html: await render(message.title, fill(row.email_body!)) }) }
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
  const failed = [
    ...lostMessages(summary),
    ...(unchecked > 0 ? [`${counted(unchecked, "driver")} left out because addresses couldn't be checked`] : []),
    // Cut short by the recheck, which counts nobody.
    ...(people.length > 0 && !(await flagLaunchedAt(HOLIDAY_FLAG)) ? ["switched off while sending"] : []),
    ...(nairobiDay(clock()) !== day ? ["stopped at midnight"] : []),
  ].map((problem) => `${row.name}: ${problem}`)
  await recordResult(row, failed.length === 0, people.length)
  return { summary, failed }
}

/* ---- Reminders ---- */

/** Tells ops to confirm a date, by phone (whoever may open Announcements) and in the shared inbox. Throws if the email fails. */
async function remindOps(row: HolidayGreeting, today: string): Promise<void> {
  const day = toDayIso(row.date)
  const left = daysBetween(today, day)
  const when = left > 1 ? `in ${left} days` : left === 1 ? "tomorrow" : left === 0 ? "today" : "already past"
  const title = `Confirm the date of ${row.name}`
  const body = `${row.name} is expected ${when}, on ${formatDate(day)}. The greeting won't go out until someone confirms the date in Announcements, under Holidays.`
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

/** Once in the week before, and once from the day before. Stamped first, so two runs can't both remind. */
async function sendReminders(today: string): Promise<{ reminded: number; failed: string[] }> {
  const rows = await prisma.holidayGreeting.findMany({
    where: { status: "planned", enabled: true, date_confirmed_at: null, date: { gte: dayDate(today), lte: dayDate(addDays(today, REMIND_DAYS_AHEAD)) } },
    orderBy: { date: "asc" },
  })
  let reminded = 0
  const failed: string[] = []
  for (const row of rows) {
    if (dateIsSure(row)) continue
    const stamp = daysBetween(today, toDayIso(row.date)) <= 1 ? "reminded_day_at" : "reminded_week_at"
    const { count } = await prisma.holidayGreeting.updateMany({
      where: { id: row.id, [stamp]: null, date_confirmed_at: null, status: "planned", enabled: true },
      data: { [stamp]: new Date() },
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

/* ---- The daily job ---- */

/**
 * Plans the coming holidays, reminds ops about dates to confirm, and sends today's greetings. Only today's: a missed
 * day is never sent late, and switching the feature on sends nothing from before.
 */
export async function runHolidayGreetings(clock: () => Date = () => new Date()) {
  const stopAt = Date.now() + SEND_FOR_MS
  if (!(await flagLaunchedAt(HOLIDAY_FLAG))) return { off: true as const }
  const today = nairobiDay(clock())
  await planHolidays(today)
  const failedSteps: string[] = []

  // What an earlier day's run left open is over now.
  for (const row of await prisma.holidayGreeting.findMany({ where: { status: "sending", date: { lt: dayDate(today) } } })) await recordResult(row, true)

  for (const row of await prisma.holidayGreeting.findMany({ where: { status: "planned", date: dayDate(today) }, orderBy: { id: "asc" } })) await claimHoliday(row.id, today)
  const sent: string[] = []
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
    } catch (error) {
      console.error(`[holidays] ${row.name} failed:`, error)
      failedSteps.push(row.name)
    }
  }

  const reminders = await sendReminders(today)
  return { sent, reminded: reminders.reminded, failedSteps: [...failedSteps, ...reminders.failed] }
}

/** Finishes a greeting that started when ops confirmed today. Nobody is watching a job, so losses are emailed to the team. */
export async function sendConfirmedHoliday(id: number): Promise<void> {
  let problems: string[]
  try {
    problems = (await sendHoliday(id, { stopAt: Date.now() + SEND_FOR_MS }))?.failed ?? []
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
    const body = `${problems.join(". ").slice(0, 500)}. Run Holiday greetings again today from Settings → Health to send the rest. Nobody gets it twice.`
    await sendAdminEmail(title, await renderTemplate(MoneyUpdate, { title, body }), "system")
  } catch (error) {
    console.error("[holidays] Couldn't email the team:", error)
  }
}
