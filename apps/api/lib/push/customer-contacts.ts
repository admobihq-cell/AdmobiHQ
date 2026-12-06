import { customerClerkClient } from "@/lib/customer/customer-clerk"

/** Clerk's Backend API caps getUserList at 100 user ids per request. */
const BATCH_SIZE = 100

export type CustomerContact = { firstName?: string; email?: string }

/**
 * First name and primary email for each customer, in one batched Clerk pass. Never throws: a
 * failed batch or a deleted user just leaves those ids out, so that person still gets the
 * channels that don't need a name or an address.
 */
export async function resolveCustomerContacts(clerkUserIds: string[]): Promise<Map<string, CustomerContact>> {
  const contacts = new Map<string, CustomerContact>()
  const uniqueIds = [...new Set(clerkUserIds)]

  for (let i = 0; i < uniqueIds.length; i += BATCH_SIZE) {
    const chunk = uniqueIds.slice(i, i + BATCH_SIZE)
    try {
      const { data } = await customerClerkClient.users.getUserList({ userId: chunk, limit: BATCH_SIZE })
      for (const user of data) {
        const primary =
          user.emailAddresses.find((e) => e.id === user.primaryEmailAddressId) ?? user.emailAddresses[0]
        contacts.set(user.id, {
          ...(user.firstName ? { firstName: user.firstName } : {}),
          ...(primary?.emailAddress ? { email: primary.emailAddress } : {}),
        })
      }
    } catch (error) {
      console.error("[push] Failed to resolve customer contacts for a batch:", error)
    }
  }

  return contacts
}
