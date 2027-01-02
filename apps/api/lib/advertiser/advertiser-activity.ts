import type { Prisma } from "@prisma/client"
import type { AdvertiserActivityItemDto, AdvertiserActivityKind } from "@workspace/ops-contracts"

import { resolveCustomerIdentities } from "@/lib/advertiser/advertiser-org"
import { prisma } from "@/lib/prisma"

type AllowTriple = { actor_type: string; action: string; entity_type: string }

/** Fail-closed allowlist — new audit actions stay invisible until added here. */
export const ADVERTISER_ACTIVITY_ALLOWLIST: readonly AllowTriple[] = [
  { actor_type: "customer", action: "create", entity_type: "campaign" },
  { actor_type: "customer", action: "update", entity_type: "campaign" },
  { actor_type: "customer", action: "delete", entity_type: "campaign" },
  { actor_type: "ops_user", action: "update", entity_type: "campaign" },
  { actor_type: "customer", action: "create", entity_type: "campaign_creative" },
  { actor_type: "customer", action: "delete", entity_type: "campaign_creative" },
  { actor_type: "customer", action: "create", entity_type: "media_asset" },
  { actor_type: "customer", action: "update", entity_type: "media_asset" },
  { actor_type: "customer", action: "delete", entity_type: "media_asset" },
  { actor_type: "customer", action: "create", entity_type: "media_folder" },
  { actor_type: "customer", action: "update", entity_type: "media_folder" },
  { actor_type: "customer", action: "delete", entity_type: "media_folder" },
  { actor_type: "customer", action: "create", entity_type: "advertiser_invitation" },
  { actor_type: "customer", action: "delete", entity_type: "advertiser_invitation" },
  { actor_type: "customer", action: "update", entity_type: "advertiser_invitation" },
  { actor_type: "customer", action: "update", entity_type: "advertiser_member" },
  { actor_type: "customer", action: "delete", entity_type: "advertiser_member" },
  { actor_type: "customer", action: "update", entity_type: "advertiser_org" },
  { actor_type: "customer", action: "create", entity_type: "advertiser_role" },
  { actor_type: "customer", action: "update", entity_type: "advertiser_role" },
  { actor_type: "customer", action: "delete", entity_type: "advertiser_role" },
]

export function isAdvertiserVisibleActivity(row: AllowTriple): boolean {
  return ADVERTISER_ACTIVITY_ALLOWLIST.some(
    (t) =>
      t.actor_type === row.actor_type &&
      t.action === row.action &&
      t.entity_type === row.entity_type,
  )
}

function kindOf(t: AllowTriple): AdvertiserActivityKind {
  if (t.actor_type === "ops_user") return "reviews"
  if (t.entity_type === "campaign") return "campaigns"
  return t.entity_type.startsWith("advertiser_") ? "team" : "files"
}

export function advertiserActivityWhere(orgId: number, kind?: AdvertiserActivityKind): Prisma.AuditEventWhereInput {
  return { org_id: orgId, OR: ADVERTISER_ACTIVITY_ALLOWLIST.filter((t) => !kind || kindOf(t) === kind).map((t) => ({ ...t })) }
}

/**
 * Every word has to appear in what the row shows: its label, the review reason or the person. Never searches the
 * audit summary, which is internal: a match would give away words the advertiser can't see.
 */
export async function advertiserActivitySearch(orgId: number, q: string): Promise<Prisma.AuditEventWhereInput> {
  const [campaigns, actors] = await Promise.all([
    prisma.campaign.findMany({ where: { org_id: orgId }, select: ACTIVITY_CAMPAIGN }),
    prisma.auditEvent.groupBy({
      by: ["actor_user_id"],
      where: { org_id: orgId, actor_type: "customer", actor_user_id: { not: null } },
    }),
  ])
  const actorIds = actors.map((a) => a.actor_user_id).filter((id): id is string => !!id)
  const identities = await resolveCustomerIdentities(actorIds, { orgId })

  return {
    AND: q.toLowerCase().split(/\s+/).filter(Boolean).slice(0, 8).map((word) => {
      const has = (text: string | null) => !!text?.toLowerCase().includes(word)
      const matches: Prisma.AuditEventWhereInput[] = [
        { actor_type: "customer", actor_user_id: { in: actorIds.filter((id) => has(actorName("customer", id, identities))) } },
      ]
      if (has(OPS_ACTOR)) matches.push({ actor_type: "ops_user" })
      for (const t of ADVERTISER_ACTIVITY_ALLOWLIST) {
        if (has(describe(t, null).label)) matches.push({ ...t })
        else if (t.entity_type === "campaign") {
          const named = campaigns.filter((campaign) => {
            const { label, detail } = describe(t, campaign)
            return has(label) || has(detail)
          })
          if (named.length) matches.push({ ...t, entity_id: { in: named.map((campaign) => String(campaign.id)) } })
        }
      }
      return { OR: matches }
    }),
  }
}

export type ActivityCursor = { createdAt: string; id: number }

export function encodeActivityCursor(createdAt: Date, id: number): string {
  return Buffer.from(JSON.stringify({ createdAt: createdAt.toISOString(), id }), "utf8").toString(
    "base64url",
  )
}

export function decodeActivityCursor(raw: string): ActivityCursor | null {
  try {
    const parsed = JSON.parse(Buffer.from(raw, "base64url").toString("utf8")) as ActivityCursor
    if (typeof parsed.createdAt !== "string" || typeof parsed.id !== "number") return null
    return parsed
  } catch {
    return null
  }
}

function baseLabel(action: string, entityType: string): string {
  const key = `${action}:${entityType}`
  switch (key) {
    case "create:campaign":
      return "Campaign created"
    case "update:campaign":
      return "Campaign updated"
    case "delete:campaign":
      return "Campaign deleted"
    case "create:campaign_creative":
      return "Creative uploaded"
    case "delete:campaign_creative":
      return "Creative removed"
    case "create:media_asset":
      return "Media uploaded"
    case "update:media_asset":
      return "Media updated"
    case "delete:media_asset":
      return "Media deleted"
    case "create:media_folder":
      return "Media folder created"
    case "update:media_folder":
      return "Media folder renamed"
    case "delete:media_folder":
      return "Media folder deleted"
    case "create:advertiser_invitation":
      return "Teammate invited"
    case "delete:advertiser_invitation":
      return "Invitation revoked"
    case "update:advertiser_invitation":
      return "Invitation accepted"
    case "update:advertiser_member":
      return "Member role changed"
    case "delete:advertiser_member":
      return "Member removed"
    case "update:advertiser_org":
      return "Organization renamed"
    case "create:advertiser_role":
      return "Role created"
    case "update:advertiser_role":
      return "Role updated"
    case "delete:advertiser_role":
      return "Role deleted"
    default:
      return "Activity"
  }
}

type ActivityRow = {
  id: number
  actor_type: string
  actor_user_id: string | null
  action: string
  entity_type: string
  entity_id: string | null
  created_at: Date
}

type Identities = Awaited<ReturnType<typeof resolveCustomerIdentities>>

const OPS_ACTOR = "Admobi review team"

const ACTIVITY_CAMPAIGN = { id: true, name: true, status: true, review_reason: true } satisfies Prisma.CampaignSelect
type ActivityCampaign = Prisma.CampaignGetPayload<{ select: typeof ACTIVITY_CAMPAIGN }>

/** The words a row shows. The campaign is null once it's deleted. */
function describe(row: AllowTriple, campaign: ActivityCampaign | null): { label: string; detail: string | null } {
  const label = baseLabel(row.action, row.entity_type)
  if (row.entity_type !== "campaign") return { label, detail: null }
  const named = campaign?.name ? `Campaign "${campaign.name}"` : "Campaign"
  if (row.actor_type === "ops_user") {
    const detail = campaign && (campaign.review_reason?.trim() ? campaign.review_reason : `Status: ${campaign.status.replace(/_/g, " ")}`)
    return { label: `${named} reviewed`, detail }
  }
  if (campaign?.name && row.action === "update" && campaign.status === "submitted") return { label: `${named} submitted`, detail: null }
  return { label: label.replace("Campaign", () => named), detail: null }
}

function actorName(actorType: string, userId: string | null, identities: Identities): string {
  if (actorType === "ops_user") return OPS_ACTOR
  if (!userId) return "Someone"
  const identity = identities.get(userId)
  return identity?.name ?? identity?.email ?? "Teammate"
}

/**
 * Activity rows for one org's feed. Actors are resolved in one batched Clerk
 * call; anyone who deleted their account or left the org is labelled
 * "Former team member" / "Jane (former team member)".
 */
export async function toAdvertiserActivityItems(rows: ActivityRow[], orgId: number): Promise<AdvertiserActivityItemDto[]> {
  const campaignIds = rows.filter((r) => r.entity_type === "campaign").map((r) => Number(r.entity_id)).filter((id) => Number.isInteger(id) && id > 0)
  const [identities, campaigns] = await Promise.all([
    resolveCustomerIdentities(
      // Ops actors are never looked up: advertisers only see "Admobi review team".
      rows.filter((r) => r.actor_type !== "ops_user").map((r) => r.actor_user_id).filter((v): v is string => !!v),
      { orgId },
    ),
    campaignIds.length ? prisma.campaign.findMany({ where: { id: { in: campaignIds } }, select: ACTIVITY_CAMPAIGN }) : [],
  ])
  const campaignById = new Map(campaigns.map((campaign) => [String(campaign.id), campaign]))
  return rows.map((row) => ({
    id: row.id,
    createdAt: row.created_at.toISOString(),
    ...describe(row, (row.entity_type === "campaign" && campaignById.get(row.entity_id ?? "")) || null),
    actorLabel: actorName(row.actor_type, row.actor_user_id, identities),
    entityType: row.entity_type,
    action: row.action,
  }))
}
