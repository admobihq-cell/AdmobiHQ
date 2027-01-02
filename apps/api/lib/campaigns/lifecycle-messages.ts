import { createHmac } from "node:crypto"
import type { ReactElement } from "react"

import { formatKes, nairobiDay, sumNullable, toDayIso } from "@workspace/ops-contracts"
import { flightRange, shortDate } from "@workspace/ops-contracts/campaign-flight"

import { periodTotals } from "@/lib/analytics/finance-queries"
import { customerClerkClient } from "@/lib/customer/customer-clerk"
import { BOOKING_MAIL, getSupportEmail } from "@/lib/email/config"
import type { Notice, SendSummary } from "@/lib/notifications/send-once"
import { optedIn } from "@/lib/notifications/wants"
import { flagLaunchedAt } from "@/lib/platform-flags"
import { prisma } from "@/lib/prisma"
import { addDays, campaignsThatRan, dayDate, daysBetween, firstRunDay, NOT_SAMPLE, playsBookedBetween, sampleLedgerOrgs, spendWrittenBefore } from "@/lib/reports/period"
import { activeMembers, memberCan, memberNow } from "@/lib/reports/recipients"
import { counted, lostMessages, SEND_FOR_MS, sendTwice } from "@/lib/reports/send-twice"
import { hashAccessToken } from "@/lib/support/support-token"

/** A missed run is made up for this many days; after that the message is stale. */
const LIVE_FOR_DAYS = 2
/** On a shorter flight this would arrive right after "live". */
const ENDING_MIN_FLIGHT_DAYS = 7
const ENDING_NOTICE_DAYS = 3
const WRAP_UP_FOR_DAYS = 7
const FEEDBACK_AFTER_DAYS = 3
const FEEDBACK_LINK_DAYS = 30
const WIN_BACK_AFTER_DAYS = 60
const WIN_BACK_EVERY_DAYS = 90
/** Clerk's cap per request. */
const CLERK_BATCH = 100
/** After this many refusals in a row Clerk is down, not one address bad. */
const CLERK_GIVE_UP_AFTER = 3
const CLERK_TIMEOUT_MS = 10_000
/** Asking one by one stops after this long, or slow answers would use up the time for sending. */
const CLERK_SINGLES_FOR_MS = 60_000

type Context = {
  now: Date
  today: string
  /** A campaign that started before this day gets no "live", and one that ended before it gets nothing of its own. */
  launchDay: string
  failedSteps: Set<string>
  /** Lower-case address to the Clerk users who have it; null when Clerk couldn't say. Asked once a run. */
  addresses: Map<string, string[] | null>
  /** Feedback requests that can't be made without UNSUBSCRIBE_SECRET. */
  noFeedbackLink: Set<string>
}
/** Reads only: each also runs just before sending, for the organizations of that group, to see what is still due. */
type Planner = (ctx: Context, orgIds?: number[]) => Promise<Notice[]>

// eslint-disable-next-line @typescript-eslint/no-explicit-any
async function render(load: () => Promise<(props: any) => ReactElement>, props: Record<string, unknown>): Promise<string> {
  const { renderTemplate } = await import("@/lib/email/render-template")
  return renderTemplate(await load(), props)
}

/* ---- Live, ending soon, finished, feedback ---- */

const SELECT = {
  id: true, org_id: true, name: true, market: true, starts_on: true, ends_on: true, reviewed_at: true, plays_booked: true,
  booked_by_ops_id: true, contact_email: true, contact_name: true, continues_campaign_id: true,
} as const

type Due = Awaited<ReturnType<typeof startedCampaigns>>[number]

/** Approved campaigns that have begun and ended at most a week ago. */
async function startedCampaigns({ today, launchDay }: Context, orgIds?: number[]) {
  const rows = await prisma.campaign.findMany({
    where: {
      AND: NOT_SAMPLE,
      status: "approved",
      org_id: orgIds ? { in: orgIds } : { not: null },
      org: { deleted_at: null },
      starts_on: { lte: dayDate(today) },
      ends_on: { gte: dayDate([addDays(today, -WRAP_UP_FOR_DAYS), launchDay].sort()[1]!) },
    },
    orderBy: { id: "asc" },
    select: SELECT,
  })
  return rows.flatMap((c) => {
    const campaign = {
      id: c.id,
      orgId: c.org_id!,
      name: c.name,
      areas: c.market ?? "",
      startsOn: toDayIso(c.starts_on!),
      endsOn: toDayIso(c.ends_on!),
      firstRun: firstRunDay(c),
      playsBooked: c.plays_booked,
      groupId: c.continues_campaign_id ?? c.id,
      contact: c.booked_by_ops_id && c.contact_email?.trim() ? { email: c.contact_email.trim(), name: c.contact_name?.trim() || "there" } : null,
    }
    // One approved after its last day never ran.
    return campaign.firstRun <= campaign.endsOn ? [campaign] : []
  })
}

const liveDue = (c: Due, { today, launchDay }: Context) =>
  c.startsOn >= launchDay && c.firstRun <= today && today <= c.endsOn && daysBetween(c.firstRun, today) <= LIVE_FOR_DAYS
const endingDue = (c: Due, today: string) => {
  const left = daysBetween(today, c.endsOn)
  return left >= 1 && left <= ENDING_NOTICE_DAYS && daysBetween(c.startsOn, c.endsOn) + 1 >= ENDING_MIN_FLIGHT_DAYS
}
const wrapUpDue = (c: Due, today: string) => c.endsOn < today
const feedbackDue = (c: Due, today: string) => daysBetween(c.endsOn, today) >= FEEDBACK_AFTER_DAYS

/**
 * Of these, the ones whose "live" goes today. Approved late, "ending soon" is due with it, and only "live" goes that
 * day. One whose "live" went earlier, for the same start, holds nothing back.
 */
async function goingLiveToday(live: Due[], today: string): Promise<Set<number>> {
  const rows = await prisma.notificationSend.findMany({
    where: { kind: "campaign_live", status: "sent", campaign_id: { in: live.map((c) => c.id) } },
    select: { campaign_id: true, dedupe_key: true, sent_at: true },
  })
  const wentBefore = (c: Due) =>
    rows.some((r) => r.campaign_id === c.id && r.dedupe_key.startsWith(`campaign_live:campaign:${c.id}:${c.startsOn}:`) && nairobiDay(r.sent_at!) < today)
  return new Set(live.filter((c) => !wentBefore(c)).map((c) => c.id))
}

/** A linked campaign, approved and at any date. */
async function groupEnds(campaigns: Due[]): Promise<Map<number, { id: number; endsOn: string }[]>> {
  const ids = [...new Set(campaigns.map((c) => c.groupId))]
  const rows = await prisma.campaign.findMany({
    where: { status: "approved", ends_on: { not: null }, OR: [{ id: { in: ids } }, { continues_campaign_id: { in: ids } }] },
    select: { id: true, continues_campaign_id: true, ends_on: true },
  })
  const groups = new Map<number, { id: number; endsOn: string }[]>()
  for (const row of rows) {
    const key = row.continues_campaign_id ?? row.id
    groups.set(key, [...(groups.get(key) ?? []), { id: row.id, endsOn: toDayIso(row.ends_on!) }])
  }
  return groups
}

/** Saves who has each address. False when Clerk refuses or takes too long. */
async function askClerk(emails: string[], addresses: Context["addresses"]): Promise<boolean> {
  let timer: NodeJS.Timeout | undefined
  try {
    const { data } = await Promise.race([
      customerClerkClient.users.getUserList({ emailAddress: emails, limit: CLERK_BATCH }),
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error("Clerk took too long")), CLERK_TIMEOUT_MS)
      }),
    ])
    for (const email of emails) {
      addresses.set(email, data.filter((user) => user.emailAddresses.some((e) => e.emailAddress.toLowerCase() === email)).map((user) => user.id))
    }
    return true
  } catch {
    return false
  } finally {
    clearTimeout(timer)
  }
}

/** One bad address fails its whole batch, so a failed batch is asked again one by one, for a minute in all. */
async function lookUpAddresses(campaigns: Due[], { addresses }: Context): Promise<void> {
  const emailOf = (c: Due) => c.contact!.email.toLowerCase()
  const emails = [...new Set(campaigns.map(emailOf))].filter((email) => !addresses.has(email))
  let refused = 0
  let singlesMs = 0
  for (let i = 0; i < emails.length; i += CLERK_BATCH) {
    const batch = emails.slice(i, i + CLERK_BATCH)
    if (refused < CLERK_GIVE_UP_AFTER) {
      if (await askClerk(batch, addresses)) {
        refused = 0
        continue
      }
      // Nobody is asked one by one any more, so only this shows that Clerk is down.
      if (singlesMs >= CLERK_SINGLES_FOR_MS) refused += 1
    }
    const startedAt = Date.now()
    for (const email of batch) {
      // Out of time isn't a refusal by itself: the next batch still gets its one call.
      if (singlesMs + Date.now() - startedAt >= CLERK_SINGLES_FOR_MS) addresses.set(email, null)
      else if (refused < CLERK_GIVE_UP_AFTER && (await askClerk([email], addresses))) refused = 0
      else {
        refused += 1
        addresses.set(email, null)
      }
    }
    singlesMs += Date.now() - startedAt
  }
  const held = campaigns.filter((c) => emails.includes(emailOf(c)) && addresses.get(emailOf(c)) === null)
  // Clerk's own message can repeat the address, so it isn't logged.
  if (held.length > 0) console.error(`[lifecycle] Clerk couldn't check the contacts of campaigns ${held.map((c) => c.id).join(", ")}; they wait for the next run`)
}

const liveSubject = (c: Due) => `campaign:${c.id}:${c.startsOn}`
const finishedSubject = (c: Due) => `campaign:${c.id}:${c.endsOn}`

/** Those whose booking contact hasn't had the message. The others aren't looked up again: if Clerk refused one, the run would fail for nothing. */
async function contactsToWrite(live: Due[], finished: Due[]): Promise<Due[]> {
  const messages = [
    ...live.map((c) => ({ c, kind: "campaign_live" as const, subject: liveSubject(c) })),
    ...finished.map((c) => ({ c, kind: "campaign_wrap_up" as const, subject: finishedSubject(c) })),
  ].flatMap((m) => (m.c.contact ? { ...m, clerkUserId: null, emailTo: m.c.contact.email } : []))
  if (messages.length === 0) return []
  const { finishedEmails } = await import("@/lib/notifications/send-once")
  const done = await finishedEmails(messages)
  return messages.filter((m) => !done.has(m)).map((m) => m.c)
}

/** The customers ops booked for who have no account. One Clerk can't check is left out, so nobody is written to twice. */
async function contactsWithoutAccount(campaigns: Due[], ctx: Context): Promise<Set<number>> {
  const withContact = campaigns.filter((c) => c.contact)
  await lookUpAddresses(withContact, ctx)
  const usersOf = (c: Due) => ctx.addresses.get(c.contact!.email.toLowerCase()) ?? null
  const asked = withContact.filter((c) => usersOf(c) !== null)
  // Removed members count too: whoever removed them doesn't want them to hear more.
  const members = await prisma.advertiserMember.findMany({
    where: { clerk_user_id: { in: asked.flatMap((c) => usersOf(c)!) } },
    select: { clerk_user_id: true, org_id: true },
  })
  const isMember = new Set(members.map((m) => `${m.org_id}:${m.clerk_user_id}`))
  return new Set(
    asked.flatMap((c) => (usersOf(c)!.some((id) => isMember.has(`${c.orgId}:${id}`)) ? [] : c.id)),
  )
}

/** The same link every time, so a retry doesn't break the one already sent. Null without the secret. */
export function feedbackToken(campaignId: number, recipient: string): string | null {
  const key = process.env.UNSUBSCRIBE_SECRET?.trim()
  return key ? createHmac("sha256", key).update(`feedback:v1:${campaignId}:${recipient}`).digest("base64url") : null
}

const campaignNotices: Planner = async (ctx, orgIds) => {
  const { today } = ctx
  const campaigns = await startedCampaigns(ctx, orgIds)
  if (campaigns.length === 0) return []
  const [members, groups] = [await activeMembers(campaigns.map((c) => c.orgId)), await groupEnds(campaigns)]
  const byId = new Map(campaigns.map((c) => [c.id, c]))
  const due = (rule: (c: Due, today: string) => boolean, { last }: { last: boolean }) =>
    campaigns.filter((c) => {
      if (!rule(c, today)) return false
      return !(groups.get(c.groupId) ?? []).some((other) => {
        if (last && other.endsOn > c.endsOn) return true
        const twin = byId.get(other.id)
        // Linked campaigns that end together get one message, about the first of them.
        return other.id < c.id && other.endsOn === c.endsOn && twin !== undefined && rule(twin, today)
      })
    })

  const live = campaigns.filter((c) => liveDue(c, ctx))
  const goingLive = await goingLiveToday(live, today)
  const ending = due((c) => endingDue(c, today) && !goingLive.has(c.id), { last: true })
  const finished = due(wrapUpDue, { last: false })
  const feedback = due(feedbackDue, { last: true })

  const noAccount = await contactsWithoutAccount(await contactsToWrite(live, finished), ctx)

  const replyTo = getSupportEmail()
  const notices: Notice[] = []
  const toMembers = (c: Due, permission: "campaigns:read" | "campaigns:write", make: (clerkUserId: string, canReport: boolean) => Notice | null) => {
    for (const member of members.get(c.orgId) ?? []) {
      const notice = memberCan(member, permission) ? make(member.clerkUserId, memberCan(member, "reports:read")) : null
      if (notice) notices.push(notice)
    }
  }
  const shared = (c: Due) => ({ audience: "customer" as const, orgId: c.orgId, campaignId: c.id })
  const contactNotice = (c: Due): Pick<Notice, "clerkUserId" | "emailTo" | "audience" | "orgId" | "campaignId"> => ({
    ...shared(c),
    clerkUserId: null,
    emailTo: c.contact!.email,
  })
  const bookingLink = async (c: Due) => {
    const url = await (await import("@/lib/bookings/booking-links")).bookingLinkFor(c.id)
    if (!url) throw new Error("No booking link")
    return { url, booking: { id: c.id, name: c.name } }
  }

  for (const c of live) {
    const startsToday = c.firstRun === today
    const title = startsToday ? "Your campaign starts today" : "Your campaign is live"
    const note = { title, body: `${c.name} runs ${c.startsOn === c.endsOn ? "on " : ""}${flightRange(c.startsOn, c.endsOn)}${c.areas ? ` in ${c.areas}` : ""}.`, href: `/campaigns/${c.id}` }
    const subject = liveSubject(c)
    const html = async (name: string, more: object = {}) =>
      render(async () => (await import("@/lib/email/templates/CampaignLive")).CampaignLive, {
        name, campaignName: c.name, campaignId: c.id, startsToday, areas: c.areas, dates: flightRange(c.startsOn, c.endsOn),
        days: daysBetween(c.startsOn, c.endsOn) + 1, playsBooked: c.playsBooked, ...more,
      })
    toMembers(c, "campaigns:read", (clerkUserId) => ({
      ...shared(c), kind: "campaign_live", subject, clerkUserId, inbox: note, push: note,
      email: { replyTo, build: async (to) => ({ subject: `${title}: ${c.name}`, html: await html(to.firstName || "there") }) },
    }))
    if (noAccount.has(c.id)) {
      notices.push({
        ...contactNotice(c), kind: "campaign_live", subject,
        email: { ...BOOKING_MAIL, build: async () => ({ subject: `${title}: ${c.name}`, html: await html(c.contact!.name, await bookingLink(c)) }) },
      })
    }
  }

  for (const c of ending) {
    const note = { title: "Your campaign ends soon", body: `${c.name} runs until ${shortDate(c.endsOn)}.`, href: `/campaigns/${c.id}` }
    toMembers(c, "campaigns:read", (clerkUserId) => ({
      ...shared(c), kind: "campaign_ending", subject: `campaign:${c.id}:${c.endsOn}`, clerkUserId, inbox: note, push: note,
      email: {
        replyTo,
        build: async (to) => ({
          subject: `${c.name} ends on ${shortDate(c.endsOn)}`,
          html: await render(async () => (await import("@/lib/email/templates/FlightEndingSoon")).FlightEndingSoon, {
            name: to.firstName || "there", campaignName: c.name, campaignId: c.id, endsOn: shortDate(c.endsOn),
          }),
        }),
      },
    }))
  }

  for (const c of finished) {
    const subject = finishedSubject(c)
    // Members get the email from `reports_daily`, with the report attached.
    toMembers(c, "campaigns:read", (clerkUserId, canReport) => {
      const note = { title: "Your campaign has finished", body: `${c.name} has finished its run.`, href: canReport ? `/reports/campaigns/${c.id}` : `/campaigns/${c.id}` }
      return { ...shared(c), kind: "campaign_wrap_up", subject, clerkUserId, inbox: note, push: note }
    })
    if (noAccount.has(c.id)) {
      notices.push({
        ...contactNotice(c), kind: "campaign_wrap_up", subject,
        email: {
          ...BOOKING_MAIL,
          build: async () => {
            const { flightAsRange, loadCampaignReport } = await import("@/lib/reports/campaign-report")
            const report = await loadCampaignReport(
              { orgId: c.orgId, canSeeMoney: false, range: flightAsRange(c.startsOn, c.endsOn), filters: { campaignId: c.id } },
              { linked: false },
            )
            if (!report) throw new Error("No report")
            return {
              subject: `Your campaign has finished: ${c.name}`,
              html: await render(async () => (await import("@/lib/email/templates/CampaignWrapUp")).CampaignWrapUp, {
                name: c.contact!.name, campaignName: c.name, campaignId: c.id, areas: c.areas, dates: flightRange(c.startsOn, c.endsOn),
                playsBooked: report.playsBooked, playsDelivered: report.playsDelivered, artwork: report.artwork.map((a) => a.name).join(", "), ...(await bookingLink(c)),
              }),
            }
          },
        },
      })
    }
  }

  for (const c of feedback) {
    toMembers(c, "campaigns:write", (clerkUserId) => {
      const token = feedbackToken(c.id, clerkUserId)
      if (!token) {
        ctx.noFeedbackLink.add(`${c.id}:${clerkUserId}`)
        return null
      }
      const note = { title: "How did it go?", body: `${c.name} has finished. Tell us how it went.`, href: `/feedback/${token}` }
      return {
        ...shared(c), kind: "campaign_feedback", subject: `campaign:${c.id}`, clerkUserId, inbox: note, push: note,
        email: {
          replyTo,
          build: async (to) => {
            const { appUrl } = await import("@/lib/reports/app-url")
            return {
              subject: `How did ${c.name} go?`,
              html: await render(async () => (await import("@/lib/email/templates/CampaignFeedback")).CampaignFeedback, {
                name: to.firstName || "there", campaignName: c.name, feedbackUrl: appUrl(`/feedback/${token}`),
              }),
            }
          },
        },
      }
    })
  }
  return notices
}

/* ---- Weekly summary ---- */

/** Monday, or Tuesday if Monday was missed: last week, for people who asked for it. Every campaign that ran, as the spend covers them all. */
const weeklyNotices: Planner = async ({ today, failedSteps }, orgIds) => {
  const weekday = new Date(today).getUTCDay()
  if (weekday !== 1 && weekday !== 2) return []
  const monday = addDays(today, 1 - weekday)
  const [start, end] = [addDays(monday, -7), addDays(monday, -1)]
  const ran = await campaignsThatRan(orgIds ?? null, start, end)
  if (ran.length === 0) return []
  const ids = [...new Set(ran.map((c) => c.orgId))]
  const sample = await sampleLedgerOrgs(ids)
  const members = [...(await activeMembers(ids.filter((id) => !sample.has(id)))).values()].flat().filter((m) => memberCan(m, "campaigns:read"))
  const wanting = await optedIn("customer", members.map((m) => m.clerkUserId), "weekly_summary", "email")
  const readers = members.filter((m) => wanting.has(m.clerkUserId))
  // Sunday's spend is written after midnight. Without it the total would be short.
  if (readers.length === 0) return []
  if (!(await spendWrittenBefore(monday))) {
    // Monday's can still go on Tuesday; Tuesday's can't.
    if (weekday === 2) failedSteps.add(`${counted(readers.length, "weekly summary", "weekly summaries")} dropped (Sunday's spend isn't written)`)
    return []
  }

  return readers.map(({ orgId, clerkUserId }): Notice => ({
    kind: "weekly_summary", subject: `org:${orgId}:week:${start}`, audience: "customer", clerkUserId, orgId,
    email: {
      replyTo: getSupportEmail(),
      build: async (to) => {
        const { appUrl } = await import("@/lib/reports/app-url")
        const mine = ran.filter((c) => c.orgId === orgId)
        const plays = await playsBookedBetween(mine.map((c) => c.id), start, end)
        const total = sumNullable(mine.map((c) => plays.get(c.id) ?? null))
        const money = memberCan(await memberNow(orgId, clerkUserId), "billing:read") ? await periodTotals(orgId, start, end) : null
        const title = `Your week: ${flightRange(start, end)}`
        return {
          subject: title,
          html: await render(async () => (await import("@/lib/email/templates/ReportSummary")).ReportSummary, {
            name: to.firstName || "there", title, intro: "Here is what you had running last week.",
            rows: [
              { label: "Campaigns that ran", value: String(mine.length) },
              ...(total === null ? [] : [{ label: "Plays booked", value: total.toLocaleString("en-KE") }]),
              ...(money ? [{ label: "Spent, all campaigns", value: formatKes(money.spent) }] : []),
            ],
            campaigns: mine.map((c) => {
              const booked = plays.get(c.id)
              return { label: c.name, value: `${flightRange(c.startsOn, c.endsOn)}${booked === undefined ? "" : `, ${booked.toLocaleString("en-KE")} plays booked last week`}` }
            }),
            cta: { label: "Open your campaigns", href: appUrl("/campaigns") },
          }),
        }
      },
    },
  }))
}

/* ---- Win-back ---- */

const winBackNotices: Planner = async ({ now, today, launchDay }, orgIds) => {
  const newest = dayDate(addDays(today, -WIN_BACK_AFTER_DAYS))
  const ended = await prisma.campaign.findMany({
    where: {
      AND: NOT_SAMPLE,
      status: "approved",
      org_id: orgIds ? { in: orgIds } : { not: null },
      org: {
        deleted_at: null,
        // Nothing that ended later, is running, is booked, or waits for review.
        campaigns: { none: { OR: [{ status: "approved", ends_on: { gt: newest } }, { status: { in: ["submitted", "changes_requested"] } }] } },
      },
      starts_on: { not: null },
      ends_on: { gte: dayDate([addDays(today, -WIN_BACK_EVERY_DAYS), launchDay].sort()[1]!), lte: newest },
    },
    orderBy: [{ ends_on: "asc" }, { id: "asc" }],
    select: { id: true, name: true, org_id: true, starts_on: true, ends_on: true, reviewed_at: true },
  })
  const last = new Map(ended.filter((c) => firstRunDay(c) <= toDayIso(c.ends_on!)).map((c) => [c.org_id!, c]))
  const members = [...(await activeMembers([...last.keys()])).values()].flat().filter((m) => memberCan(m, "campaigns:write"))
  const recent = await prisma.notificationSend.findMany({
    where: {
      kind: "reengagement", status: "sent", clerk_user_id: { in: members.map((m) => m.clerkUserId) },
      sent_at: { gte: new Date(now.getTime() - WIN_BACK_EVERY_DAYS * 86_400_000) },
    },
    select: { clerk_user_id: true },
  })
  const hadOne = new Set(recent.map((row) => row.clerk_user_id))
  return members.filter((m) => !hadOne.has(m.clerkUserId)).map(({ orgId, clerkUserId }): Notice => {
    const campaign = last.get(orgId)!
    return {
      kind: "reengagement", subject: `org:${orgId}:after:${campaign.id}`, audience: "customer", clerkUserId, orgId,
      email: {
        // The email asks them to reply, and our sender address can't receive.
        replyTo: getSupportEmail(),
        build: async (to) => ({
          subject: "Ready for your next campaign?",
          html: await render(async () => (await import("@/lib/email/templates/AdvertiserReengagement")).AdvertiserReengagement, {
            name: to.firstName || "there", lastCampaignName: campaign.name,
          }),
        }),
      },
    }
  })
}

/* ---- The job ---- */

const PLANNERS: { step: string; kinds: Notice["kind"][]; plan: Planner }[] = [
  { step: "campaign messages", kinds: ["campaign_live", "campaign_ending", "campaign_wrap_up", "campaign_feedback"], plan: campaignNotices },
  { step: "weekly summaries", kinds: ["weekly_summary"], plan: weeklyNotices },
  { step: "win-back emails", kinds: ["reengagement"], plan: winBackNotices },
]

const sameMessage = (n: Notice) => `${n.kind}|${n.subject}|${n.clerkUserId ?? n.emailTo}`

/** Daily at 08:30 Nairobi. Safe to run again or twice at once: `notification_sends` holds one row per message. */
export async function runLifecycleDaily(now: Date = new Date()): Promise<Partial<SendSummary> & { off?: true; failedSteps?: string[] }> {
  const stopAt = Date.now() + SEND_FOR_MS
  const launchedAt = await flagLaunchedAt("lifecycle_messages")
  if (!launchedAt) return { off: true }
  const ctx: Context = { now, today: nairobiDay(now), launchDay: nairobiDay(launchedAt), failedSteps: new Set(), addresses: new Map(), noFeedbackLink: new Set() }

  let notices: Notice[] = []
  for (const { step, plan } of PLANNERS) {
    try {
      notices.push(...(await plan(ctx)))
    } catch (error) {
      console.error(`[lifecycle] ${step} failed:`, error)
      ctx.failedSteps.add(step)
    }
  }

  // The links must work before anyone gets them. Without them only the requests wait for the next run.
  const links = {
    data: notices.flatMap((n) =>
      n.kind === "campaign_feedback"
        ? {
            campaign_id: n.campaignId!,
            recipient_key: n.clerkUserId!,
            token_hash: hashAccessToken(feedbackToken(n.campaignId!, n.clerkUserId!)!),
            expires_at: new Date(now.getTime() + FEEDBACK_LINK_DAYS * 86_400_000),
          }
        : [],
    ),
    skipDuplicates: true,
  }
  try {
    await prisma.campaignFeedback.createMany(links)
  } catch (error) {
    console.error("[lifecycle] saving the feedback links failed:", error)
    ctx.failedSteps.add("feedback requests")
    notices = notices.filter((n) => n.kind !== "campaign_feedback")
  }

  const sent = await sendTwice(notices, {
    stopAt,
    recheck: async (chunk) => {
      const orgIds = [...new Set(chunk.map((n) => n.orgId!))]
      const still = new Set<string>()
      for (const { kinds, plan } of PLANNERS) {
        if (chunk.some((n) => kinds.includes(n.kind))) for (const n of await plan(ctx, orgIds)) still.add(sameMessage(n))
      }
      return chunk.filter((n) => still.has(sameMessage(n)))
    },
  })
  const unchecked = [...ctx.addresses.values()].filter((users) => users === null).length
  if (unchecked > 0) ctx.failedSteps.add(`${counted(unchecked, "booking contact")} couldn't be checked`)
  if (ctx.noFeedbackLink.size > 0) ctx.failedSteps.add(`${counted(ctx.noFeedbackLink.size, "feedback request")} skipped (UNSUBSCRIBE_SECRET isn't set)`)
  return { ...sent, failedSteps: [...ctx.failedSteps, ...lostMessages(sent)] }
}
