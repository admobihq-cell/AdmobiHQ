import { clerkClient } from "@clerk/nextjs/server"
import type { OpsPermission } from "@workspace/ops-contracts"

import { prisma } from "@/lib/prisma"
import { sendExpoPushMessages } from "@/lib/push/expo-push"
import { recordPushTickets } from "@/lib/push/receipts"

export type OpsAlertType =
  | "campaign"
  | "campaign_submission"
  | "fleet"
  | "driver"
  | "waitlist"
  | "media-kit"
  | "support"
  | "safety"
  | "finance"

const TYPE_LABELS: Record<OpsAlertType, string> = {
  campaign: "Campaign brief",
  campaign_submission: "Campaign submission",
  fleet: "Fleet partnership",
  driver: "Driver lead",
  waitlist: "Waitlist signup",
  "media-kit": "Media kit request",
  support: "Support case",
  safety: "SOS",
  finance: "Finance",
}

/** "campaign" is the anonymous marketing-site brief and routes to the leads
 * queue; "campaign_submission" is a signed-in advertiser's real campaign and
 * routes to the campaigns review queue. Do NOT collapse these — repointing
 * "campaign" would silently misroute every existing marketing-lead alert. */
const ROUTE_SEGMENT: Record<OpsAlertType, string> = {
  campaign: "leads",
  campaign_submission: "campaigns",
  fleet: "fleet",
  driver: "drivers",
  waitlist: "waitlist",
  "media-kit": "media-kit",
  support: "support",
  safety: "sos",
  finance: "finances",
}

/** Who may read each alert: the permission of the screen it opens. SOS is an emergency, so it reaches everyone. */
const PERMISSION: Record<OpsAlertType, OpsPermission | null> = {
  campaign: "leads",
  campaign_submission: "campaigns",
  fleet: "fleet",
  driver: "drivers",
  waitlist: "waitlist",
  "media-kit": "media_kit",
  support: "support",
  safety: null,
  finance: "finances",
}

/** Which of `userIds` hold `permission`, by the same rules as `resolveOpsPermissions` in lib/auth.ts. */
async function withPermission(userIds: string[], permission: OpsPermission): Promise<Set<string>> {
  const organizationId = process.env.CLERK_ORG_ID
  if (!organizationId) return new Set(userIds)
  const [memberships, assignments, fallback] = await Promise.all([
    // The team is far below 100, as in the team route.
    (await clerkClient()).organizations.getOrganizationMembershipList({ organizationId, limit: 100 }),
    prisma.opsRoleAssignment.findMany({ where: { clerk_user_id: { in: userIds } }, include: { role: true } }),
    prisma.opsRole.findUnique({ where: { name: "Member" } }),
  ])
  const clerkRole = new Map(memberships.data.map((m) => [m.publicUserData?.userId, m.role]))
  const assigned = new Map(assignments.map((a) => [a.clerk_user_id, a.role.permissions]))
  return new Set(
    userIds.filter((id) => {
      const role = clerkRole.get(id)
      if (!role) return false
      return role === "org:admin" || (assigned.get(id) ?? fallback?.permissions ?? []).includes(permission)
    }),
  )
}

export type OpsStaffAlertInput = {
  type: OpsAlertType
  entityId: number
  submitterName: string
  submitterCompany?: string
  /**
   * SOS overrides the default "New <label>" / submitter-name copy: an
   * emergency needs its own wording, its own red colour, and its own Android
   * channel — without a registered high-importance channel Android silently
   * downgrades the alert and the sound never plays. Every override defaults to
   * today's value, so no existing alert type changes behaviour.
   */
  title?: string
  body?: string
  channelId?: string
  color?: string
  /** Overrides the `/(ops)/<segment>/<entityId>` deep link — finance alerts
   * point at the single ops-mobile finances screen, which has no [id] route. */
  href?: string
}

/** Fire-and-forget push to the devices of ops staff who may see what it is about. */
export async function notifyOpsStaffAlert(input: OpsStaffAlertInput) {
  try {
    let tokens = await prisma.opsPushToken.findMany({
      select: { id: true, expo_push_token: true, clerk_user_id: true },
    })
    const permission = PERMISSION[input.type]
    if (permission && tokens.length > 0) {
      try {
        const allowed = await withPermission([...new Set(tokens.map((t) => t.clerk_user_id))], permission)
        tokens = tokens.filter((t) => allowed.has(t.clerk_user_id))
      } catch (error) {
        // An alert nobody gets is worse than one a colleague without the role sees.
        console.error("[push] Couldn't read staff roles, alerting everyone:", error)
      }
    }

    if (tokens.length === 0) {
      return
    }

    const title = input.title ?? `New ${TYPE_LABELS[input.type]}`
    const body =
      input.body ??
      (input.submitterCompany
        ? `${input.submitterName} · ${input.submitterCompany}`
        : input.submitterName)
    const segment = ROUTE_SEGMENT[input.type]

    const messages = tokens.map((row) => ({
      to: row.expo_push_token,
      title,
      body,
      sound: "default" as const,
      channelId: input.channelId ?? "default",
      color: input.color ?? "#0b6e4f",
      priority: "high" as const,
      data: {
        type: input.type,
        id: String(input.entityId),
        href: input.href ?? `/(ops)/${segment}/${input.entityId}`,
      },
    }))

    const { outcomes, invalidTokens } = await sendExpoPushMessages(messages)

    await recordPushTickets({ audience: "ops", outcomes })

    if (invalidTokens.length > 0) {
      await prisma.opsPushToken.deleteMany({
        where: { expo_push_token: { in: invalidTokens } },
      })
    }

    const queued = outcomes.filter((outcome) => outcome.status === "queued").length
    console.log(
      `[push] Ops alert queued (${input.type} #${input.entityId}) for ${queued}/${tokens.length} device(s)`,
    )
  } catch (error) {
    console.error("[push] Failed to notify ops staff:", error)
  }
}
