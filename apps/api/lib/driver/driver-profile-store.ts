import type { Prisma } from "@prisma/client"

import { sendWelcome } from "@/lib/notifications/account-notices"
import { prisma } from "@/lib/prisma"

/** A driver's first authenticated call to /v1/driver/profile creates their draft
 * row — there's no separate "create profile" step — and sends their welcome. */
export async function getOrCreateDriverProfile(clerkUserId: string) {
  const mine = {
    where: { clerk_user_id: clerkUserId },
    include: { documents: { orderBy: { created_at: "asc" } } },
  } as const
  const existing = await prisma.driverProfile.findUnique(mine)
  if (existing) return existing
  // Not an upsert, which can't say which of two first calls created the row.
  const { count } = await prisma.driverProfile.createMany({ data: [{ clerk_user_id: clerkUserId }], skipDuplicates: true })
  if (count > 0) sendWelcome("driver", clerkUserId)
  return prisma.driverProfile.findUniqueOrThrow(mine)
}

export const EDITABLE_STATUSES = new Set(["draft", "changes_requested", "rejected"])

/**
 * Runs `write` with the profile row locked, or returns null when it stopped being editable since it
 * was read: a slow upload can outlast a submit, and nothing may change under a reviewer. The same
 * rule as `whileEditable` for campaigns.
 */
export function whileProfileEditable<T>(profileId: number, write: (tx: Prisma.TransactionClient) => Promise<T>): Promise<T | null> {
  return prisma.$transaction(
    async (tx) => {
      const [row] = await tx.$queryRaw<{ status: string }[]>`SELECT status FROM driver_profiles WHERE id = ${profileId} FOR UPDATE`
      return row && EDITABLE_STATUSES.has(row.status) ? write(tx) : null
    },
    { maxWait: 10_000, timeout: 20_000 },
  )
}

export const PROFILE_LOCKED = "Your application was submitted while you were changing it. Refresh to see where it stands."

/** Everything that decides where a driver's money goes. */
export const PAYOUT_FIELDS = [
  "payout_method",
  "payout_mpesa_msisdn",
  "payout_bank_name",
  "payout_bank_account",
  "payout_bank_code",
] as const
