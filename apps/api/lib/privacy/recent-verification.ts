import { verifyToken } from "@clerk/backend"
import { reverificationErrorResponse } from "@clerk/backend/internal"
import { headers } from "next/headers"

/** How recently the user must have confirmed who they are (Clerk's "strict"). */
const MAX_AGE_MINUTES = 10

/**
 * Clerk's `fva` session claim is [minutes since first factor, minutes since
 * second factor], -1 for a factor never used. Mirrors Clerk's own "strict"
 * check: the second factor must be fresh when the user has one, otherwise the
 * first (password or emailed code).
 */
export function isRecentlyVerified(fva: unknown): boolean {
  if (!Array.isArray(fva) || fva.length !== 2 || !fva.every((n) => Number.isInteger(n))) return false
  const [first, second] = fva as [number, number]
  const fresh = (age: number) => age !== -1 && age < MAX_AGE_MINUTES
  return second === -1 ? fresh(first) : fresh(second)
}

/**
 * Step-up check for the privacy routes (data export, account deletion): a
 * signed-in session alone isn't enough. Returns Clerk's reverification 403
 * when the user hasn't confirmed their identity in the last 10 minutes — the
 * web apps' useReverification() then opens Clerk's verify dialog (emailed
 * code or password) and retries. Null means go ahead.
 */
export async function requireRecentVerification(app: "customer" | "driver"): Promise<Response | null> {
  const authHeader = (await headers()).get("authorization")
  const bearer = authHeader?.startsWith("Bearer ") ? authHeader.slice("Bearer ".length).trim() : null
  if (bearer) {
    try {
      const payload = await verifyToken(bearer, {
        secretKey: app === "customer" ? process.env.CUSTOMER_CLERK_SECRET_KEY : process.env.DRIVER_CLERK_SECRET_KEY,
      })
      if (isRecentlyVerified((payload as { fva?: unknown }).fva)) return null
    } catch {
      // Fall through: the caller's auth check already accepted this token.
    }
  }
  return reverificationErrorResponse("strict")
}
