import { handleCallback } from "@vercel/queue"

import { sosEscalationMessageSchema } from "@workspace/ops-contracts"

import { escalateIncident } from "@/lib/safety/escalate-incident"
import { MAX_ESCALATION_TRIES, escalationRetrySeconds } from "@/lib/safety/escalation-queue"

export const maxDuration = 300

const receive = handleCallback(
  async (message, { deliveryCount }) => {
    const parsed = sosEscalationMessageSchema.safeParse(message)
    if (!parsed.success) {
      // It would be just as wrong next time.
      console.error("[sos] Ignored a timer message that makes no sense:", message)
      return
    }
    await escalateIncident(parsed.data, { lastTry: deliveryCount >= MAX_ESCALATION_TRIES })
  },
  {
    retry: (error, { deliveryCount }) => {
      if (deliveryCount < MAX_ESCALATION_TRIES) {
        console.warn(`[sos] Escalation try ${deliveryCount} failed, trying again:`, error)
        return { afterSeconds: escalationRetrySeconds(deliveryCount) }
      }
      console.error(`[sos] ESCALATION GAVE UP after ${deliveryCount} tries:`, error)
      return { acknowledge: true }
    },
  },
)

/** Called by Vercel Queues only (the trigger in vercel.json keeps it off the internet), 3 and 10 minutes after an SOS. */
// A plain function, because Next's build refuses the type handleCallback returns.
export async function POST(req: Request) {
  return receive(req)
}
