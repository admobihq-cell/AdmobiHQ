import { createHash } from "node:crypto"

import type { SafetyIncident } from "@prisma/client"

import { SAFETY_TERMINAL_STATUSES, SOS_ESCALATION_SECONDS, formatLabel, type SosEscalationMessage, type SosEscalationStage } from "@workspace/ops-contracts"

import { isAdmobiEmail } from "@/lib/allowed-email"
import { getAdminEmails } from "@/lib/email/config"
import { sendEmail } from "@/lib/email/send-email"
import { loadOpsStaff, staffEmailsFor, type OpsStaff } from "@/lib/ops-staff"
import { notifyOpsStaffAlert } from "@/lib/push/ops-alerts"
import { prisma } from "@/lib/prisma"
import { liveChannel, publishLive } from "@/lib/realtime"
import { incidentEmail } from "@/lib/safety/create-incident"
import { appendSystemUpdate } from "@/lib/safety/safety-incident-store"

/** The column each stage claims before it alerts anyone. */
const STAGE_COLUMN = { staff: "escalated_at", admins: "admins_alerted_at" } as const satisfies Record<SosEscalationStage, keyof SafetyIncident>
/** Starts the team note written once a stage has alerted people. Without that note, a claimed stage never finished. */
const DONE_NOTE: Record<SosEscalationStage, string> = { staff: "No answer after 3 minutes.", admins: "No answer after 10 minutes." }

/** The clocks of the database and the function can differ a little. */
const CLOCK_SLACK_MS = 15_000

/** A claim older than this belongs to a run that is dead: the queue's route may run for 300 seconds (its maxDuration). */
const DEAD_AFTER_MS = 300_000 + CLOCK_SLACK_MS

/** A hung request must not use up the function's time: the claim would stay and nobody would be alerted. */
const STEP_TIMEOUT_MS = 45_000

async function within<T>(work: Promise<T>, what: string, ms = STEP_TIMEOUT_MS): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined
  const late = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error(`${what} took too long`)), ms)
  })
  try {
    return await Promise.race([work, late])
  } finally {
    clearTimeout(timer)
  }
}

/** Runs one way of alerting. A failure counts as nobody reached. */
async function reached<T>(what: string, id: number, work: () => Promise<T>): Promise<T | 0> {
  try {
    return await work()
  } catch (error) {
    console.error(`[sos] ${what} failed for SOS #${id}:`, error)
    return 0
  }
}

/** Every ops admin, or null when they can't be looked up. Without a company address they can't open ops, so they're left out. */
async function findAdmins(): Promise<OpsStaff[] | null> {
  try {
    const staff = (await within(loadOpsStaff(), "Staff lookup")) ?? []
    const admins = staff.filter((person) => person.role === "admin" && person.email && isAdmobiEmail(person.email))
    return admins.length > 0 ? admins : null
  } catch (error) {
    console.error("[sos] Couldn't read the admins, ringing every ops phone:", error)
    return null
  }
}

const EMAIL_TRIES = 3
const STILL_WAITING_TIMEOUT_MS = 5_000

/** Null when it stopped because `waiting` said no. */
async function emailWithRetries(send: (finalTry: boolean) => ReturnType<typeof sendEmail>, waiting: () => Promise<boolean>): Promise<number | null> {
  for (let attempt = 1; ; attempt++) {
    try {
      const sent = await within(send(attempt === EMAIL_TRIES), "Email")
      return "to" in sent && sent.to ? sent.to.length : 0
    } catch (error) {
      if (attempt === EMAIL_TRIES) throw error
      await new Promise((resolve) => setTimeout(resolve, attempt * 1000))
      if (!(await waiting())) return null
    }
  }
}

const clockTime = (at: Date) => at.toLocaleTimeString("en-GB", { timeZone: "Africa/Nairobi", hour: "2-digit", minute: "2-digit" })
/** A report nobody has answered. A driver's cancel never sets acknowledged_at, so the status is checked too. */
const stillWaiting = (id: number) => ({ id, acknowledged_at: null, status: { notIn: [...SAFETY_TERMINAL_STATUSES] } })

/**
 * Marks the stage as being sent by this run, only on a report still waiting. False when there is
 * nothing to do. Throws when it should be tried again later.
 */
async function claim(id: number, stage: SosEscalationStage, claimedAt: Date, lastTry: boolean): Promise<boolean> {
  const column = STAGE_COLUMN[stage]
  const waiting = stillWaiting(id)
  const due = new Date(claimedAt.getTime() - SOS_ESCALATION_SECONDS[stage] * 1000 + CLOCK_SLACK_MS)
  const take = (from: Date | null) =>
    prisma.safetyIncident.updateMany({ where: { ...waiting, [column]: from, created_at: { lte: due } }, data: { [column]: claimedAt } })
  if ((await take(null)).count > 0) return true

  const incident = await prisma.safetyIncident.findFirst({ where: waiting })
  if (!incident) return false
  // Thrown, not dropped, so a real timer that is early comes back.
  if (incident.created_at > due) throw new Error(`SOS #${id} (${stage}) isn't due yet`)

  const finished = await prisma.safetyIncidentUpdate.count({
    where: { incident_id: id, author_type: "system", internal_note: true, body: { startsWith: DONE_NOTE[stage] } },
  })
  if (finished > 0) return false

  // Another run is sending it, or died half way. Alerting twice is better than not at all, so the last try doesn't wait.
  const held = incident[column]
  if (held && (lastTry || claimedAt.getTime() - held.getTime() > DEAD_AFTER_MS)) {
    console.error(`[sos] SOS #${id} (${stage}) was claimed at ${held.toISOString()} and never finished. Taking over.`)
    if ((await take(held)).count > 0) return true
  }
  throw new Error(`SOS #${id} (${stage}) was claimed by another run that hasn't finished`)
}

/**
 * Nobody has answered an SOS: alerts all ops staff again ("staff"), or every ops admin whatever their
 * alert settings say ("admins"). Safe to run twice: the stage is claimed first, and only on a report
 * still waiting.
 *
 * Throws, with the claim released, when it has to be tried again: nobody could be alerted, or at the
 * admins stage the email wasn't accepted, no admin phone was reached though some are registered, or the
 * admins couldn't be looked up. Phones that could be reached ring again next time. The same email isn't
 * sent twice, with one exception: when Resend's answers never arrive, the third try of each run can add
 * one more. On `lastTry` an accepted email is enough.
 *
 * It also throws before the stage is due. Vercel keeps the queue's route private, but @vercel/queue
 * doesn't check who is calling: if someone did reach it, they could only do what the timer is about to do.
 */
export async function escalateIncident(
  { incidentId: id, stage }: SosEscalationMessage,
  { lastTry = false }: { lastTry?: boolean } = {},
): Promise<"alerted" | "stopped"> {
  const column = STAGE_COLUMN[stage]
  const claimedAt = new Date()
  if (!(await claim(id, stage, claimedAt, lastTry))) return "stopped"
  const release = () =>
    prisma.safetyIncident
      .updateMany({ where: { id, [column]: claimedAt }, data: { [column]: null } })
      .catch((error) => console.error(`[sos] Couldn't release the ${stage} claim on SOS #${id}:`, error))

  try {
    const incident = await prisma.safetyIncident.findUniqueOrThrow({ where: { id } })
    const driverName = incident.driver_name ?? "A driver"
    // Someone may answer while this is being sent, so it says when it was true.
    const asOf = clockTime(claimedAt)
    const title = `🚨 SOS still waiting: ${formatLabel(incident.type)}`
    const admins = stage === "admins" ? await findAdmins() : null

    const [phones, sent] = await Promise.all([
      reached("Phone alert", id, () =>
        within(
          notifyOpsStaffAlert({
            type: "safety",
            entityId: id,
            submitterName: driverName,
            title,
            body: `${driverName} · no answer as of ${asOf} · tap to respond`,
            channelId: "safety",
            color: "#dc2626",
            onlyUserIds: admins?.map((person) => person.userId),
          }),
          "Phone alert",
        ),
      ),
      reached("Email", id, async () => {
        // The time the stage was due, not now: every run must write the very same email, see the key below.
        const dueAt = clockTime(new Date(incident.created_at.getTime() + SOS_ESCALATION_SECONDS[stage] * 1000))
        const people = stage === "admins" ? (admins ?? []).flatMap((person) => person.email ?? []) : await within(staffEmailsFor("safety"), "Staff lookup")
        const to = [...new Set([...getAdminEmails(), ...people])].sort()
        const subject = `🚨 SOS #${id} still waiting as of ${dueAt}: ${formatLabel(incident.type)} — ${driverName}`
        const html = await incidentEmail(incident, dueAt)
        // The same for every run, so a run repeated for the phones doesn't email again. Made from the content
        // too: under an old key, Resend would drop an email that now goes to more people.
        // Resend's docs don't say whether it also remembers a refusal under its key. If it does, every later run
        // would get that refusal back and no admin an email, so the final try of each run has a key of its own.
        // A second email is better than none.
        const content = createHash("sha256").update(JSON.stringify([to, subject, html])).digest("hex").slice(0, 32)
        const key = `sos-${id}-${incident.created_at.getTime()}-${stage}-${content}`
        return emailWithRetries(
          (finalTry) => sendEmail(to, subject, html, { idempotencyKey: finalTry ? `${key}-${claimedAt.getTime()}` : key }),
          // If that can't be read in time, send: an extra email is better than a missed one.
          () => within(prisma.safetyIncident.count({ where: stillWaiting(id) }), "Checking for an answer", STILL_WAITING_TIMEOUT_MS).then((count) => count > 0, () => true),
        )
      }),
    ])
    if (sent === null) {
      await release()
      return "stopped"
    }
    const emails = sent
    if (phones + emails === 0) throw new Error(`Nobody could be alerted about SOS #${id} (${stage})`)
    if (stage === "admins") {
      // Every admin, by phone and by email. An admin without the app has only the email.
      if (emails === 0) throw new Error(`The email to the admins about SOS #${id} wasn't accepted`)
      if (!admins) {
        if (!lastTry) throw new Error(`The admins couldn't be looked up for SOS #${id}`)
        console.error(`[sos] ADMINS NOT FOUND for SOS #${id}. Alerted every ops phone and the shared inbox instead.`)
      } else if (phones === 0) {
        // Counted after sending, which removes the phones Expo says are gone.
        const registered = await prisma.opsPushToken.count({ where: { clerk_user_id: { in: admins.map((person) => person.userId) } } }).catch((error) => {
          // On the last try it's only for the log line, and must not undo an accepted email.
          if (!lastTry) throw error
          console.error(`[sos] Couldn't count the admin phones for SOS #${id}:`, error)
          return null
        })
        if (registered !== 0) {
          if (!lastTry) throw new Error(`No admin phone could be reached about SOS #${id}`)
          console.error(`[sos] NO ADMIN PHONE REACHED for SOS #${id} (registered: ${registered ?? "unknown"}). The email was accepted.`)
        }
      }
    }
    if (phones === 0 || emails === 0) console.error(`[sos] SOS #${id} (${stage}) reached ${phones} phone(s) and ${emails} email address(es)`)

    // People have been alerted, so a failure from here on must not send it all again.
    await appendSystemUpdate(
      id,
      `${DONE_NOTE[stage]} Alerted ${admins ? "every admin" : "all ops staff"}${stage === "staff" ? " again" : ""}: ${phones} ${phones === 1 ? "phone" : "phones"}, ${emails} ${emails === 1 ? "email" : "emails"}.`,
      { internal: true },
    ).catch((error) => console.error(`[sos] Couldn't note the escalation of SOS #${id}:`, error))
    await publishLive([liveChannel.ops], { topic: "sos", id })
    return "alerted"
  } catch (error) {
    await release()
    throw error
  }
}
