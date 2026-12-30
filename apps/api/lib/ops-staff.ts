import { clerkClient } from "@clerk/nextjs/server"

import { mayGetAlert, wantsAlert, type AlertChannel, type OpsAccess, type OpsAlertType, type OpsPermission } from "@workspace/ops-contracts"

import { isAdmobiEmail } from "@/lib/allowed-email"
import { prisma } from "@/lib/prisma"

export type OpsStaff = OpsAccess & { userId: string; email: string | null }

/** Everyone in the ops organization, by the same rules as `resolveOpsPermissions` in lib/auth.ts. Null when there's no organization to ask. */
export async function loadOpsStaff(): Promise<OpsStaff[] | null> {
  const organizationId = process.env.CLERK_ORG_ID
  if (!organizationId) return null
  const [memberships, assignments, fallback] = await Promise.all([
    // The team is far below 100, as in the team route.
    (await clerkClient()).organizations.getOrganizationMembershipList({ organizationId, limit: 100 }),
    prisma.opsRoleAssignment.findMany({ include: { role: true } }),
    prisma.opsRole.findUnique({ where: { name: "Member" } }),
  ])
  const assigned = new Map(assignments.map((a) => [a.clerk_user_id, a.role.permissions]))
  return memberships.data.flatMap((m) => {
    const userId = m.publicUserData?.userId
    if (!userId) return []
    return {
      userId,
      email: m.publicUserData?.identifier ?? null,
      role: m.role === "org:admin" ? ("admin" as const) : ("member" as const),
      permissions: (assigned.get(userId) ?? fallback?.permissions ?? []) as OpsPermission[],
    }
  })
}

/** Which of `staff` may get this alert this way, and haven't turned it off. */
export async function staffWanting(staff: OpsStaff[], type: OpsAlertType, channel: AlertChannel): Promise<OpsStaff[]> {
  const allowed = staff.filter((person) => mayGetAlert(person, type, channel))
  let choices = new Map<string, boolean>()
  try {
    const rows = await prisma.opsAlertPreference.findMany({ where: { type, channel }, select: { clerk_user_id: true, enabled: true } })
    choices = new Map(rows.map((row) => [row.clerk_user_id, row.enabled]))
  } catch (error) {
    console.error("[alerts] Couldn't read preferences, using the defaults:", error)
  }
  return allowed.filter((person) => wantsAlert(person, type, channel, choices.get(person.userId)))
}

/** Addresses for an alert email, on top of the shared inbox. None if they can't be looked up: the shared inbox still gets it. */
export async function staffEmailsFor(type: OpsAlertType): Promise<string[]> {
  try {
    const staff = await staffWanting((await loadOpsStaff()) ?? [], type, "email")
    return staff.flatMap((person) => (person.email && isAdmobiEmail(person.email) ? person.email : []))
  } catch (error) {
    console.error("[alerts] Couldn't read staff, emailing the shared inbox only:", error)
    return []
  }
}

/** Every admin's address. Empty if staff can't be looked up. */
export async function opsAdminEmails(): Promise<string[]> {
  try {
    const staff = (await loadOpsStaff()) ?? []
    return staff.flatMap((person) => (person.role === "admin" && person.email && isAdmobiEmail(person.email) ? person.email : []))
  } catch (error) {
    console.error("[alerts] Couldn't read the admins:", error)
    return []
  }
}
