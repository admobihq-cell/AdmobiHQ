import { PAUSE_COPY, pauseRowKey, type PauseKey } from "@workspace/ops-contracts"

import { jsonError } from "@/lib/api-utils"
import { prisma } from "@/lib/prisma"

/** Carries the message ops wrote for whoever is refused. */
export class PausedError extends Error {}

/** Read from the database every time: a pause must not wait for the public config cache to expire. */
async function pausedMessage(key: PauseKey): Promise<string | null> {
  const row = await prisma.platformFlag.findUnique({
    where: { key: pauseRowKey(key) },
    select: { enabled: true, message: true },
  })
  return row?.enabled ? row.message || PAUSE_COPY[key].message : null
}

export async function assertNotPaused(key: PauseKey): Promise<void> {
  const message = await pausedMessage(key)
  if (message) throw new PausedError(message)
}

/** 409, never a 5xx: the console reads a 5xx on a payout as "the money may have been sent". */
export const pausedErrorResponse = (error: PausedError) => jsonError(error.message, 409)

/** For the top of a route: the refusal, or null when none of these is paused. */
export async function pausedResponse(...keys: PauseKey[]) {
  for (const key of keys) {
    const message = await pausedMessage(key)
    if (message) return pausedErrorResponse(new PausedError(message))
  }
  return null
}
