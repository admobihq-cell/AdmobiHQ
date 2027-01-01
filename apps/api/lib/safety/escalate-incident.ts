import type { SafetyIncident } from "@prisma/client"

import { SAFETY_TERMINAL_STATUSES, SOS_ESCALATION_SECONDS, formatLabel, type SosEscalationMessage, type SosEscalationStage } from "@workspace/ops-contracts"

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
const STAGE_MINUTES: Record<SosEscalationStage, number> = { staff: 3, admins: 10 }

/** The clocks of the database and the function can differ a little. */
const CLOCK_SLACK_MS = 15_000

/** A hung request must not use up the function's time: the claim would stay and nobody would be alerted. */
const STEP_TIMEOUT_MS = 45_000

async function within<T>(work: Promise<T>, what: string): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined
  const late = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error(`${what} took too long`)), STEP_TIMEOUT_MS)
  })
  try {
    return await Promise.race([work, late])
  } finally {
    clearTimeout(timer)
  }
}

/** Runs one way of alerting. A failure counts as nobody reached. */
async function reached(what: string, id: number, work: () => Promise<number>): Promise<number> {
  try {
    return await within(work(), what)
  } catch (error) {
    console.error(`[sos] ${what} failed for SOS #${id}:`, error)
    return 0
  }
}

/** Every ops admin, or null when they can't be looked up. */
async function findAdmins(): Promise<OpsStaff[] | null> {
  try {
    const admins = ((await within(loadOpsStaff(), "Staff lookup")) ?? []).filter((person) => person.role === "admin")
    return admins.length > 0 ? admins : null
  } catch (error) {
    console.error("[sos] Couldn't read the admins, ringing every ops phone:", error)
    return null
  }
}

/**
 * Nobody has answered an SOS: alerts all ops staff again ("staff"), or every ops admin whatever their
 * alert settings say ("admins"). Safe to run twice: the stage is claimed first, and only on a report
 * still waiting. Throws when nobody could be alerted, with the claim released, so it can be tried again.
 *
 * It also throws before the stage is due. Vercel keeps the queue's route private, but @vercel/queue
 * doesn't check who is calling: if someone did reach it, they could only do what the timer is about to do.
 */
export async function escalateIncident({ incidentId: id, stage }: SosEscalationMessage): Promise<"alerted" | "stopped"> {
  const column = STAGE_COLUMN[stage]
  const claimedAt = new Date()
  // A driver's cancel never sets acknowledged_at, so the status is checked too.
  const waiting = { id, [column]: null, acknowledged_at: null, status: { notIn: [...SAFETY_TERMINAL_STATUSES] } }
  const due = new Date(claimedAt.getTime() - SOS_ESCALATION_SECONDS[stage] * 1000 + CLOCK_SLACK_MS)
  const { count } = await prisma.safetyIncident.updateMany({
    where: { ...waiting, created_at: { lte: due } },
    data: { [column]: claimedAt },
  })
  if (count === 0) {
    // Thrown, not dropped, so a real timer that is early comes back.
    if (await prisma.safetyIncident.count({ where: { ...waiting, created_at: { gt: due } } })) throw new Error(`SOS #${id} (${stage}) isn't due yet`)
    return "stopped"
  }

  try {
    const incident = await prisma.safetyIncident.findUniqueOrThrow({ where: { id } })
    const driverName = incident.driver_name ?? "A driver"
    // Someone may answer while this is being sent, so it says when it was true.
    const asOf = claimedAt.toLocaleTimeString("en-GB", { timeZone: "Africa/Nairobi", hour: "2-digit", minute: "2-digit" })
    const title = `🚨 SOS still waiting: ${formatLabel(incident.type)}`
    const admins = stage === "admins" ? await findAdmins() : null

    const [phones, emails] = await Promise.all([
      reached("Phone alert", id, () =>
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
      ),
      reached("Email", id, async () => {
        const people = stage === "admins" ? (admins ?? []).flatMap((person) => person.email ?? []) : await staffEmailsFor("safety")
        const sent = await sendEmail(
          [...getAdminEmails(), ...people],
          `🚨 SOS #${id} still waiting as of ${asOf}: ${formatLabel(incident.type)} — ${driverName}`,
          await incidentEmail(incident, asOf),
          // New for each try: a key from a try that failed, or from a report with this number in another
          // environment, would make Resend drop this one.
          { idempotencyKey: `sos-${id}-${stage}-${claimedAt.getTime()}` },
        )
        return "to" in sent && sent.to ? sent.to.length : 0
      }),
    ])
    if (phones + emails === 0) throw new Error(`Nobody could be alerted about SOS #${id} (${stage})`)
    if (phones === 0 || emails === 0) console.error(`[sos] SOS #${id} (${stage}) reached ${phones} phone(s) and ${emails} email address(es)`)

    // Best effort: people have been alerted, so nothing here may send it all again.
    await publishLive([liveChannel.ops], { topic: "sos", id })
    await appendSystemUpdate(
      id,
      `No answer after ${STAGE_MINUTES[stage]} minutes. Alerted ${admins ? "every admin" : "all ops staff"}${stage === "staff" ? " again" : ""}: ${phones} ${phones === 1 ? "phone" : "phones"}, ${emails} ${emails === 1 ? "email" : "emails"}.`,
      { internal: true },
    ).catch((error) => console.error(`[sos] Couldn't note the escalation of SOS #${id}:`, error))
    return "alerted"
  } catch (error) {
    await prisma.safetyIncident
      .updateMany({ where: { id, [column]: claimedAt }, data: { [column]: null } })
      .catch((releaseError) => console.error(`[sos] Couldn't release the ${stage} claim on SOS #${id}:`, releaseError))
    throw error
  }
}
