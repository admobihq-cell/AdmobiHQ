import type { NotificationAudience } from "@workspace/ops-contracts"

import { customerClerkClient } from "@/lib/customer/customer-clerk"
import { driverClerkClient } from "@/lib/driver/driver-clerk"

/** Clerk's cap on ids per request. */
const BATCH_SIZE = 100

export type Contact = { firstName?: string; email?: string }

/**
 * Names and addresses, in batches. Unlike `resolveCustomerContacts` it says who couldn't be looked up (`failed`, worth
 * another try), apart from who has no account or address any more.
 */
export async function resolveContacts(audience: NotificationAudience, clerkUserIds: string[]): Promise<{ contacts: Map<string, Contact>; failed: Set<string> }> {
  const client = audience === "customer" ? customerClerkClient : driverClerkClient
  const contacts = new Map<string, Contact>()
  const failed = new Set<string>()
  const ids = [...new Set(clerkUserIds)]
  for (let i = 0; i < ids.length; i += BATCH_SIZE) {
    const chunk = ids.slice(i, i + BATCH_SIZE)
    try {
      const { data } = await client.users.getUserList({ userId: chunk, limit: BATCH_SIZE })
      for (const user of data) {
        const primary = user.emailAddresses.find((e) => e.id === user.primaryEmailAddressId) ?? user.emailAddresses[0]
        contacts.set(user.id, { firstName: user.firstName ?? undefined, email: primary?.emailAddress })
      }
    } catch (error) {
      console.error(`[notifications] Couldn't look up ${audience} contacts:`, error)
      for (const id of chunk) failed.add(id)
    }
  }
  return { contacts, failed }
}
