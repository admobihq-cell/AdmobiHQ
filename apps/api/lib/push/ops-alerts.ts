import type { OpsAlertType } from "@workspace/ops-contracts"

import { loadOpsStaff, staffWanting } from "@/lib/ops-staff"
import { prisma } from "@/lib/prisma"
import { sendExpoPushMessages } from "@/lib/push/expo-push"
import { recordPushTickets } from "@/lib/push/receipts"

/** Alerts that ring phones; a driver application only sends email. */
export type OpsPushAlertType = Exclude<OpsAlertType, "driver_application">

const TYPE_LABELS: Record<OpsPushAlertType, string> = {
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
const ROUTE_SEGMENT: Record<OpsPushAlertType, string> = {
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

export type OpsStaffAlertInput = {
  type: OpsPushAlertType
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
  /** Only these people's phones, whatever their alert settings say. */
  onlyUserIds?: string[]
}

/**
 * Push to the devices of ops staff who may see what it is about. Never throws: returns how many
 * phones Expo accepted it for, so a caller that must reach someone can try again on 0.
 */
export async function notifyOpsStaffAlert(input: OpsStaffAlertInput): Promise<number> {
  let queued = 0
  try {
    let tokens = await prisma.opsPushToken.findMany({
      select: { id: true, expo_push_token: true, clerk_user_id: true },
    })
    // An SOS is an emergency: every phone rings, so there is nobody to look up.
    if (input.onlyUserIds) {
      const only = new Set(input.onlyUserIds)
      tokens = tokens.filter((t) => only.has(t.clerk_user_id))
    } else if (input.type !== "safety" && tokens.length > 0) {
      try {
        const staff = await loadOpsStaff()
        if (staff) {
          const wanting = new Set((await staffWanting(staff, input.type, "push")).map((person) => person.userId))
          tokens = tokens.filter((t) => wanting.has(t.clerk_user_id))
        }
      } catch (error) {
        // An alert nobody gets is worse than one a colleague without the role sees.
        console.error("[push] Couldn't read staff roles, alerting everyone:", error)
      }
    }

    if (tokens.length === 0) {
      return 0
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
    // Counted first: if the bookkeeping below fails, the phones have still rung.
    queued = outcomes.filter((outcome) => outcome.status === "queued").length

    await recordPushTickets({ audience: "ops", outcomes })

    if (invalidTokens.length > 0) {
      await prisma.opsPushToken.deleteMany({
        where: { expo_push_token: { in: invalidTokens } },
      })
    }

    console.log(
      `[push] Ops alert queued (${input.type} #${input.entityId}) for ${queued}/${tokens.length} device(s)`,
    )
  } catch (error) {
    console.error("[push] Failed to notify ops staff:", error)
  }
  return queued
}
