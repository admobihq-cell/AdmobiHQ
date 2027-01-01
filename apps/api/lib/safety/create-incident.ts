import type { Prisma, SafetyIncident } from "@prisma/client"

import { formatLabel, type SafetyIncidentType } from "@workspace/ops-contracts"

import { reviewUrl } from "@/lib/email/templates/AdminAlert"
import { SafetyIncidentAlert } from "@/lib/email/templates/SafetyIncidentAlert"
import { renderTemplate } from "@/lib/email/render-template"
import { sendAdminEmail } from "@/lib/email/send-email"
import { finishAfterResponse } from "@/lib/finish-after-response"
import { notifyOpsStaffAlert } from "@/lib/push/ops-alerts"
import { prisma } from "@/lib/prisma"
import { liveChannel, publishLive } from "@/lib/realtime"
import { scheduleEscalation } from "@/lib/safety/escalation-queue"
import { severityForType } from "@/lib/safety/safety-incident"

/** The ops email about an SOS. `waitingAsOf` is for one nobody has answered. */
export function incidentEmail(incident: SafetyIncident, waitingAsOf?: string): Promise<string> {
  const { reported_lat: lat, reported_lng: lng } = incident
  return renderTemplate(SafetyIncidentAlert, {
    incidentId: incident.id,
    driverName: incident.driver_name ?? "A driver",
    driverPhone: incident.driver_phone,
    type: incident.type,
    severity: incident.severity,
    description: incident.description,
    mapsUrl: lat === null || lng === null ? null : `https://www.google.com/maps?q=${lat},${lng}`,
    opsUrl: reviewUrl(`/sos/${incident.id}`),
    createdAt: incident.created_at,
    place: incident.reported_place,
    loggedBy: incident.logged_by_name,
    waitingAsOf,
  })
}

const TIMER_WAIT_MS = 2000

/**
 * Sets the escalation timers, and waits for the queue to have them, for 2 seconds at most: they are
 * what still alerts people if the server dies right after answering. Never throws. Safe to call again
 * for the same report: the queue keeps one timer per stage.
 */
export async function ensureTimers(incident: SafetyIncident): Promise<void> {
  const set = scheduleEscalation(incident)
  // If it is slower than that, it carries on after the response.
  finishAfterResponse(set)
  let timer: ReturnType<typeof setTimeout> | undefined
  await Promise.race([set, new Promise<void>((resolve) => (timer = setTimeout(resolve, TIMER_WAIT_MS)))])
  clearTimeout(timer)
}

/**
 * Files an SOS, from the driver's app or logged by staff, and alerts ops. Throws only when it could
 * not be saved. The alerts start at once and run on past the response, each on its own, so a slow or
 * broken one can't delay the answer, fail a saved report or stop the others. Only the timers are waited for.
 */
export async function createIncident(
  data: Omit<Prisma.SafetyIncidentUncheckedCreateInput, "severity" | "type"> & { type: SafetyIncidentType },
  audit: (incident: SafetyIncident) => Promise<void>,
): Promise<SafetyIncident> {
  const incident = await prisma.safetyIncident.create({ data: { ...data, severity: severityForType(data.type) } })
  const driverName = incident.driver_name ?? "A driver"

  const run = async (what: string, work: () => Promise<unknown>) => {
    try {
      await work()
    } catch (error) {
      console.error(`[sos] ${what} failed for SOS #${incident.id}:`, error)
    }
  }
  finishAfterResponse(
    Promise.all([
      // `actor` is the staff member who logged it: their own screen needs no alarm.
      run("Live update", () =>
        publishLive([liveChannel.ops], { topic: "sos", id: incident.id, ...(incident.logged_by_clerk_id ? { actor: incident.logged_by_clerk_id } : {}) }),
      ),
      run("Phone alert", () =>
        notifyOpsStaffAlert({
          type: "safety",
          entityId: incident.id,
          submitterName: driverName,
          title: `🚨 SOS — ${formatLabel(incident.type)}`,
          body: `${driverName} · tap to respond`,
          channelId: "safety",
          color: "#dc2626",
        }),
      ),
      run("Email", async () =>
        sendAdminEmail(`🚨 SOS #${incident.id}: ${formatLabel(incident.type)} — ${driverName}`, await incidentEmail(incident), "safety"),
      ),
      run("Activity entry", () => audit(incident)),
    ]),
  )
  await ensureTimers(incident)
  return incident
}
