import type { SafetyIncident } from "@prisma/client"

import { SOS_ESCALATION_SECONDS, SOS_ESCALATION_STAGES, type SosEscalationMessage } from "@workspace/ops-contracts"

/** Also in vercel.json, where it connects the queue to app/api/queues/sos-escalation. */
export const SOS_ESCALATION_TOPIC = "sos-escalation"
/** After this many tries at one stage, stop. About 8 minutes with the waits below. vercel.json allows 2 more, for a last try that crashes. */
export const MAX_ESCALATION_TRIES = 10
export const escalationRetrySeconds = (tries: number) => Math.min(60, 5 * 2 ** tries)

/**
 * Starts the 3 and 10 minute timers for an SOS. Never throws: the report has been saved and ops
 * alerted by now, so a queue that is down costs only the second alert.
 */
export async function scheduleEscalation({ id, created_at }: Pick<SafetyIncident, "id" | "created_at">): Promise<void> {
  // VERCEL is missing in production too when the project hides Vercel's system variables: try anyway, so it's logged.
  if (!process.env.VERCEL && process.env.NODE_ENV !== "production") {
    console.warn(`[sos] No timer for SOS #${id}: Vercel Queues only runs on Vercel`)
    return
  }
  try {
    // Loaded here so a broken package can't stop an SOS from being filed.
    const { send } = await import("@vercel/queue")
    await Promise.all(
      SOS_ESCALATION_STAGES.map(async (stage) => {
        const message: SosEscalationMessage = { incidentId: id, stage }
        const options = { delaySeconds: SOS_ESCALATION_SECONDS[stage], idempotencyKey: `sos-${id}-${created_at.getTime()}-${stage}` }
        try {
          // The key makes the second try safe when the first one did arrive.
          await send(SOS_ESCALATION_TOPIC, message, options).catch(() => send(SOS_ESCALATION_TOPIC, message, options))
        } catch (error) {
          console.error(`[sos] ESCALATION TIMER NOT SET for SOS #${id} (${stage}). Nobody will be alerted again:`, error)
        }
      }),
    )
  } catch (error) {
    console.error(`[sos] ESCALATION TIMER NOT SET for SOS #${id}. Nobody will be alerted again:`, error)
  }
}
