import { createHash } from "node:crypto"

import { Prisma } from "@prisma/client"

import {
  NOTIFICATION_AUDIENCES,
  OPTIONAL_NOTIFICATIONS,
  type NotificationAudience,
  type NotificationSendKind,
  type OptionalNotificationType,
  type OutreachChannel,
} from "@workspace/ops-contracts"
import { emailColors } from "@workspace/email"

import { restrictedUserIds, restrictionFor } from "@/lib/access/restrictions"
import { sendEmail, type EmailAttachment } from "@/lib/email/send-email"
import { resolveContacts, type Contact } from "@/lib/notifications/contacts"
import { canUnsubscribe, unsubscribeHeaders, unsubscribePageUrl, unsubscribeToken } from "@/lib/notifications/unsubscribe"
import { optedIn, preferenceFor } from "@/lib/notifications/wants"
import { prisma } from "@/lib/prisma"
import { sendExpoPushMessages } from "@/lib/push/expo-push"
import { recordPushTickets } from "@/lib/push/receipts"
import { liveChannel, publishLive } from "@/lib/realtime"

export const MAX_ATTEMPTS = 3

/* ---- The ledger ---- */

export type SendEntry = {
  key: string
  kind: string
  channel: OutreachChannel
  audience: NotificationAudience
  clerkUserId: string | null
  orgId?: number | null
  campaignId?: number | null
}
/** `attempt` proves the claim is still ours: another run that takes it over counts one higher. */
export type Claim = { key: string; attempt: number }

/**
 * Takes the messages that are ours to send: new ones, failed ones, and ones claimed over 15 minutes ago by a run that
 * died, up to three attempts. One that died on its third is marked failed. Returns key → attempt; a key left out is done, given up on, or being sent elsewhere.
 */
export async function claimSends(entries: SendEntry[], db: Prisma.TransactionClient = prisma): Promise<Map<string, number>> {
  // One row per key, or Postgres refuses the statement; in one order, so two runs can't deadlock.
  const unique = [...new Map(entries.map((e) => [e.key, e])).values()].sort((a, b) => (a.key < b.key ? -1 : 1))
  if (unique.length === 0) return new Map()
  const now = Prisma.sql`(now() AT TIME ZONE 'UTC')`
  const values = unique.map(
    (e) => Prisma.sql`(${e.key}, ${e.kind}, ${e.channel}, ${e.audience}, ${e.clerkUserId}, ${e.orgId ?? null}, ${e.campaignId ?? null}, 'claimed', 1, ${now})`,
  )
  const rows = await db.$queryRaw<{ dedupe_key: string; attempts: number; status: string }[]>`
    INSERT INTO notification_sends AS s (dedupe_key, kind, channel, audience, clerk_user_id, org_id, campaign_id, status, attempts, claimed_at)
    VALUES ${Prisma.join(values)}
    ON CONFLICT (dedupe_key) DO UPDATE SET
      status = CASE WHEN s.attempts < ${MAX_ATTEMPTS} THEN 'claimed' ELSE 'failed' END,
      attempts = CASE WHEN s.attempts < ${MAX_ATTEMPTS} THEN s.attempts + 1 ELSE s.attempts END,
      claimed_at = CASE WHEN s.attempts < ${MAX_ATTEMPTS} THEN ${now} ELSE s.claimed_at END,
      error = CASE WHEN s.attempts < ${MAX_ATTEMPTS} THEN NULL ELSE 'The last attempt never finished' END
    WHERE (s.status = 'failed' AND s.attempts < ${MAX_ATTEMPTS})
      OR (s.status = 'claimed' AND s.claimed_at < ${now} - interval '15 minutes')
    RETURNING s.dedupe_key, s.attempts, s.status`
  return new Map(rows.flatMap((row) => (row.status === "claimed" ? [[row.dedupe_key, row.attempts] as const] : [])))
}

/** Records how claimed messages ended. Does nothing to one that another run has since taken over. */
export async function settleSends(
  claims: Claim[],
  status: "sent" | "failed" | "skipped",
  error: string | null = null,
  db: Prisma.TransactionClient = prisma,
): Promise<void> {
  if (claims.length === 0) return
  await db.notificationSend.updateMany({
    where: { status: "claimed", OR: claims.map((c) => ({ dedupe_key: c.key, attempts: c.attempt })) },
    data: { status, sent_at: status === "sent" ? new Date() : null, error: error?.slice(0, 300) ?? null },
  })
}

/** Gives back claims nobody tried to send, without using up an attempt. */
async function releaseSends(claims: Claim[]): Promise<void> {
  await prisma.notificationSend.updateMany({
    where: { status: "claimed", OR: claims.map((c) => ({ dedupe_key: c.key, attempts: c.attempt })) },
    data: { status: "failed", attempts: { decrement: 1 }, error: "Ran out of time" },
  })
}

/* ---- Sending ---- */

export type Notice = {
  kind: NotificationSendKind
  /** What it's about and its dates or period, e.g. `campaign:42:2027-01-05:2027-01-12`. The same again is the same message. */
  subject: string
  audience: NotificationAudience
  /** Null for someone without an account. They get email only, and of the optional kinds only those about their own booking. */
  clerkUserId: string | null
  /** Only used without an account; everyone else's address comes from Clerk. */
  emailTo?: string
  orgId?: number | null
  campaignId?: number | null
  /** `type` is the inbox row's type, if not the kind. Drivers' inbox rows have no link. */
  inbox?: { title: string; body: string; href?: string; type?: string }
  /** `image` is a picture's public address. Phones load it themselves, and show the alert without it if they can't. */
  push?: { title: string; body: string; href?: string; image?: string }
  email?: {
    from?: string
    replyTo?: string
    /** Called only when it will be sent, so make links and PDFs here. The unsubscribe line is added for you. */
    build: (to: Contact) => Promise<{ subject: string; html: string; attachments?: EmailAttachment[] }>
  }
}

export type SendSummary = {
  inbox: number
  push: number
  email: number
  /** Recorded and never tried again: turned off, restricted, no phone or no address. */
  skipped: number
  /** The next run tries these again, three attempts in all. */
  failed: number
  /** Notices left for the next run because `stopAt` passed. Some may have only their email left. */
  notReached: number
  /** Optional emails not sent or recorded because UNSUBSCRIBE_SECRET isn't set. They go once it is. */
  emailsHeldNoUnsubscribeSecret: number
}

/** About the person's own booking, so it goes to someone without an account, who has no choices to save. */
const BOOKING_KINDS: readonly NotificationSendKind[] = ["campaign_live", "campaign_wrap_up"]

const sha256 = (text: string) => createHash("sha256").update(text).digest("hex")

/** kind:subject:recipient:channel. An address is hashed, so the ledger holds none. */
export function sendKey(notice: Pick<Notice, "kind" | "subject" | "clerkUserId" | "emailTo">, channel: OutreachChannel): string {
  const recipient = notice.clerkUserId ?? `email-${sha256((notice.emailTo ?? "").trim().toLowerCase())}`
  return `${notice.kind}:${notice.subject}:${recipient}:${channel}`
}

/** Which of these emails need nothing more: sent, not allowed, or given up on after the last attempt. */
export async function finishedEmails<T extends Parameters<typeof sendKey>[0]>(notices: T[]): Promise<Set<T>> {
  const rows = await prisma.notificationSend.findMany({
    where: {
      dedupe_key: { in: notices.map((notice) => sendKey(notice, "email")) },
      OR: [{ status: { in: ["sent", "skipped"] } }, { status: "failed", attempts: { gte: MAX_ATTEMPTS } }],
    },
    select: { dedupe_key: true },
  })
  const done = new Set(rows.map((row) => row.dedupe_key))
  return new Set(notices.filter((notice) => done.has(sendKey(notice, "email"))))
}

type Job = { notice: Notice; channel: OutreachChannel; key: string; blocked: string | null }
type Claimed = Job & { attempt: number }

const isOptional = (notice: Notice) => preferenceFor(notice.kind, "email") !== null || preferenceFor(notice.kind, "push") !== null

/** Why each message may not go, read just before sending. */
async function blockedReasons(jobs: Job[]): Promise<void> {
  const optional = jobs.filter((job) => isOptional(job.notice))
  for (const audience of new Set(optional.map((job) => job.notice.audience))) {
    const mine = optional.filter((job) => job.notice.audience === audience)
    const restricted = await restrictedUserIds(audience)
    for (const job of mine) {
      const { clerkUserId, orgId, kind } = job.notice
      if (clerkUserId === null && !BOOKING_KINDS.includes(kind)) job.blocked = "No account, so they couldn't turn it off"
      else if ((clerkUserId && restricted.has(clerkUserId)) || (orgId != null && (await restrictionFor("org", orgId)))) job.blocked = "Restricted"
    }
    for (const channel of ["push", "email"] as const) {
      for (const kind of new Set(mine.map((job) => job.notice.kind))) {
        const asked = mine.filter((job) => job.channel === channel && job.notice.kind === kind && job.notice.clerkUserId && !job.blocked)
        if (asked.length === 0) continue
        const wanting = await optedIn(audience, asked.map((job) => job.notice.clerkUserId!), kind, channel)
        for (const job of asked) if (!wanting.has(job.notice.clerkUserId!)) job.blocked = "Turned off"
      }
    }
  }
}

/** Claims, and settles the ones that may not go. Returns what is left to send. */
async function claimJobs(jobs: Job[], summary: SendSummary, db?: Prisma.TransactionClient): Promise<Claimed[]> {
  const attempts = await claimSends(
    jobs.map(({ notice, channel, key }) => ({ key, channel, kind: notice.kind, audience: notice.audience, clerkUserId: notice.clerkUserId, orgId: notice.orgId, campaignId: notice.campaignId })),
    db,
  )
  const claimed = jobs.flatMap((job) => (attempts.has(job.key) ? { ...job, attempt: attempts.get(job.key)! } : []))
  const blocked = claimed.filter((job) => job.blocked)
  for (const reason of new Set(blocked.map((job) => job.blocked!))) {
    await settleSends(blocked.filter((job) => job.blocked === reason), "skipped", reason, db)
  }
  summary.skipped += blocked.length
  return claimed.filter((job) => !job.blocked)
}

/** The rows and their record are saved together, so a message is in the inbox exactly once. */
async function writeInbox(jobs: Job[], summary: SendSummary): Promise<void> {
  if (jobs.length === 0) return
  const counts = { ...summary }
  const written = await prisma.$transaction(async (tx) => {
    const claimed = await claimJobs(jobs, counts, tx)
    const rows = (audience: NotificationAudience) =>
      claimed.flatMap(({ notice }) => {
        if (notice.audience !== audience) return []
        const { title, body, href, type } = notice.inbox!
        return { clerk_user_id: notice.clerkUserId!, type: type ?? notice.kind, title, body, href: href ?? null, org_id: notice.orgId ?? null }
      })
    await tx.customerNotification.createMany({ data: rows("customer") })
    await tx.driverNotification.createMany({ data: rows("driver").map(({ clerk_user_id, type, title, body }) => ({ clerk_user_id, type, title, body })) })
    await settleSends(claimed, "sent", null, tx)
    return claimed
  })
  summary.skipped = counts.skipped
  summary.inbox += written.length
  await Promise.all(
    written.map(({ notice }) => publishLive([liveChannel.user(notice.clerkUserId!)], { topic: "notification", type: notice.inbox!.type ?? notice.kind })),
  )
}

async function sendPushes(jobs: Job[], audience: NotificationAudience, summary: SendSummary): Promise<void> {
  const claimed = await claimJobs(jobs, summary)
  if (claimed.length === 0) return
  const where = { clerk_user_id: { in: claimed.map((job) => job.notice.clerkUserId!) } }
  const select = { clerk_user_id: true, expo_push_token: true } as const
  const tokens = audience === "customer" ? await prisma.customerPushToken.findMany({ where, select }) : await prisma.driverPushToken.findMany({ where, select })

  const messages = claimed.flatMap((job) =>
    tokens
      .filter((token) => token.clerk_user_id === job.notice.clerkUserId)
      .map((token) => ({
        job,
        payload: {
          to: token.expo_push_token,
          title: job.notice.push!.title,
          body: job.notice.push!.body,
          sound: "default" as const,
          channelId: "default",
          color: "#0b6e4f",
          priority: "high" as const,
          data: (job.notice.push!.href ? { href: job.notice.push!.href } : {}) as Record<string, string>,
          ...(job.notice.push!.image ? { richContent: { image: job.notice.push!.image } } : {}),
        },
      })),
  )
  // Never throws; the outcomes come back in the order sent.
  const { outcomes, invalidTokens } = await sendExpoPushMessages(messages.map((m) => m.payload))

  const sent: Claimed[] = []
  const noPhone: Claimed[] = []
  const failed: Claimed[] = []
  let reason = ""
  for (const job of claimed) {
    const mine = outcomes.filter((_, i) => messages[i]!.job === job)
    const error = mine.find((o) => o.status === "error" && !invalidTokens.includes(o.token))
    if (mine.some((o) => o.status === "queued")) sent.push(job)
    else if (error?.status === "error") {
      failed.push(job)
      reason = error.errorMessage ?? error.errorCode
    } else noPhone.push(job)
  }
  await settleSends(sent, "sent")
  await settleSends(noPhone, "skipped", "No phone to send to")
  await settleSends(failed, "failed", reason)
  summary.push += sent.length
  summary.skipped += noPhone.length
  summary.failed += failed.length

  try {
    await recordPushTickets({ audience, outcomes })
    if (invalidTokens.length > 0) {
      const dead = { where: { expo_push_token: { in: invalidTokens } } }
      await (audience === "customer" ? prisma.customerPushToken.deleteMany(dead) : prisma.driverPushToken.deleteMany(dead))
    }
  } catch (error) {
    console.error("[notifications] Push sent, but its receipts weren't saved:", error)
  }
}

function withUnsubscribe(html: string, type: OptionalNotificationType, token: string): string {
  const line = `<p style="margin:0;padding:0 16px 24px;text-align:center;font-family:sans-serif;font-size:12px;line-height:18px;color:${emailColors.muted}">You get this because &ldquo;${OPTIONAL_NOTIFICATIONS[type].label}&rdquo; is on. <a href="${unsubscribePageUrl(token)}" style="color:${emailColors.muted}">Turn off these emails</a></p>`
  const end = html.lastIndexOf("</body>")
  return end === -1 ? html + line : html.slice(0, end) + line + html.slice(end)
}

async function sendEmails(jobs: Job[], audience: NotificationAudience, summary: SendSummary, late: Set<Notice>, stopAt = Infinity): Promise<void> {
  const claimed = await claimJobs(jobs, summary)
  const ids = claimed.flatMap((job) => job.notice.clerkUserId ?? [])
  const lookup = ids.length > 0 ? await resolveContacts(audience, ids) : null

  // One at a time, and each recorded at once: a run that is killed leaves at most one in doubt.
  for (const [i, job] of claimed.entries()) {
    if (Date.now() >= stopAt) {
      await releaseSends(claimed.slice(i))
      for (const left of claimed.slice(i)) late.add(left.notice)
      return
    }
    const { notice, key } = job
    const finish = async (status: "sent" | "failed" | "skipped", error?: string) => {
      await settleSends([job], status, error)
      summary[status === "sent" ? "email" : status] += 1
    }
    if (notice.clerkUserId && lookup?.failed.has(notice.clerkUserId)) {
      await finish("failed", "Couldn't look up their address")
      continue
    }
    const contact = notice.clerkUserId ? (lookup?.contacts.get(notice.clerkUserId) ?? {}) : { email: notice.emailTo?.trim() }
    if (!contact.email) {
      await finish("skipped", "No email address")
      continue
    }
    let result: { success: boolean }
    try {
      const { from, replyTo, build } = notice.email!
      const { subject, html, attachments } = await build(contact)
      const type = preferenceFor(notice.kind, "email")
      const token = type && notice.clerkUserId ? unsubscribeToken({ audience, clerkUserId: notice.clerkUserId, type }) : null
      if (type && notice.clerkUserId && !token) throw new Error("UNSUBSCRIBE_SECRET isn't set")
      result = await sendEmail(contact.email, subject, type && token ? withUnsubscribe(html, type, token) : html, {
        from,
        replyTo,
        attachments,
        headers: token ? unsubscribeHeaders(token) : undefined,
        // Resend takes up to 256 plain characters.
        idempotencyKey: /^[\x21-\x7e]{1,256}$/.test(key) ? key : sha256(key),
      })
    } catch (error) {
      await finish("failed", error instanceof Error ? error.message : String(error))
      continue
    }
    await (result.success ? finish("sent") : finish("skipped", "No email address"))
  }
}

const goesBy = (notice: Notice, channel: OutreachChannel) =>
  channel === "email" ? Boolean(notice.email) : Boolean(notice.clerkUserId && (channel === "push" ? notice.push : notice.inbox))

/** A chunk of emails must finish well inside the 15 minutes a claim lasts. */
const EMAIL_CHUNK = 20
const CHUNK = 100

/**
 * Sends each notice at most once per person and channel, however often or however many at once it runs. Call it again
 * with the same notices to retry failures. Everyone's inbox and push go first, then the emails one by one, so a run that
 * hits `stopAt` has still reached everybody. Choices and restrictions are read just before each group.
 *
 * One bad recipient never stops the rest. It throws only when the database can't be used: fine in a job, but a route
 * should catch it. `recheck` gets each group just before it goes and returns the ones still due; it sees a notice twice,
 * before its inbox and push and again before its email.
 */
export async function sendNotices(
  notices: Notice[],
  { stopAt, recheck }: { stopAt?: number; recheck?: (chunk: Notice[]) => Promise<Notice[]> } = {},
): Promise<SendSummary> {
  const summary: SendSummary = { inbox: 0, push: 0, email: 0, skipped: 0, failed: 0, notReached: 0, emailsHeldNoUnsubscribeSecret: 0 }
  const late = new Set<Notice>()

  const inGroups = async (channels: OutreachChannel[], size: number, send: (jobs: Job[]) => Promise<void>) => {
    const wanted = notices.filter((notice) => channels.some((channel) => goesBy(notice, channel)))
    for (let i = 0; i < wanted.length; i += size) {
      if (stopAt !== undefined && Date.now() >= stopAt) {
        for (const notice of wanted.slice(i)) late.add(notice)
        return
      }
      const group = wanted.slice(i, i + size)
      const jobs = new Map<string, Job>()
      for (const notice of recheck ? await recheck(group) : group) {
        for (const channel of channels) {
          const key = sendKey(notice, channel)
          if (goesBy(notice, channel) && !jobs.has(key)) jobs.set(key, { notice, channel, key, blocked: null })
        }
      }
      const all = [...jobs.values()]
      await blockedReasons(all)
      await send(all)
    }
  }

  await inGroups(["in_app", "push"], CHUNK, async (jobs) => {
    await writeInbox(jobs.filter((job) => job.channel === "in_app"), summary)
    for (const audience of NOTIFICATION_AUDIENCES) {
      await sendPushes(jobs.filter((job) => job.channel === "push" && job.notice.audience === audience), audience, summary)
    }
  })
  await inGroups(["email"], EMAIL_CHUNK, async (jobs) => {
    const held = canUnsubscribe() ? [] : jobs.filter((job) => !job.blocked && job.notice.clerkUserId && preferenceFor(job.notice.kind, "email"))
    summary.emailsHeldNoUnsubscribeSecret += held.length
    for (const audience of NOTIFICATION_AUDIENCES) {
      await sendEmails(jobs.filter((job) => !held.includes(job) && job.notice.audience === audience), audience, summary, late, stopAt)
    }
  })

  summary.notReached = late.size
  if (summary.emailsHeldNoUnsubscribeSecret > 0) {
    console.error(`[notifications] UNSUBSCRIBE_SECRET isn't set: held back ${summary.emailsHeldNoUnsubscribeSecret} optional email(s)`)
  }
  return summary
}
