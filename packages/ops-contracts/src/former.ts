/**
 * Labels for records whose owner no longer exists — a deleted organization, a
 * deleted or departed teammate, a driver who deleted their account, staff who
 * left Admobi. History is never deleted with them (campaigns, money, activity
 * stay for reporting and tax), so every screen needs to say who it *was*
 * instead of showing a blank or a dash. Use these everywhere so the wording is
 * the same in ops, the advertiser app and the driver app.
 */

export const FORMER_LABEL = {
  /** An advertiser organization that was deleted. */
  advertiser: "Former advertiser",
  /** An advertiser user who deleted their account or left the organization. */
  teamMember: "Former team member",
  /** A driver who deleted their account. */
  driver: "Former driver",
  /** An Admobi ops user who is no longer on the team. */
  staff: "Former staff",
} as const

export type FormerKind = keyof typeof FORMER_LABEL

/**
 * "Java House (former advertiser)" when a name survives, otherwise the bare
 * label ("Former advertiser").
 */
export function formerName(name: string | null | undefined, kind: FormerKind): string {
  const trimmed = name?.trim()
  return trimmed ? `${trimmed} (${FORMER_LABEL[kind].toLowerCase()})` : FORMER_LABEL[kind]
}

/**
 * Display name for an advertiser organization on any record: the name, marked
 * when the org was deleted; "Former advertiser" when the record predates
 * tombstoning and lost its org link entirely.
 */
export function orgDisplayName(
  org: { name: string | null; deleted_at?: Date | string | null } | null | undefined,
): string {
  if (!org) return FORMER_LABEL.advertiser
  return org.deleted_at ? formerName(org.name, "advertiser") : (org.name?.trim() || FORMER_LABEL.advertiser)
}
