/**
 * Constants shared by the finance queries and the finance screens. Kept apart from finance.ts,
 * which imports the database pool and must never end up in a browser bundle.
 */

import { FORMER_LABEL } from "@workspace/ops-contracts"

/** "Former advertiser" and "No campaign" keep a ledger row visible when its owner is gone. */
export const DELETED_ORG = FORMER_LABEL.advertiser
export const NO_CAMPAIGN = "No campaign"
export const FORMER_DRIVER = FORMER_LABEL.driver

/** SQL for a driver profile's name, marked once the driver deleted their account. */
export const driverLabelSql = (alias: string) =>
  `CASE WHEN ${alias}.status = 'deleted' THEN ${alias}.full_name || ' (former driver)' ELSE ${alias}.full_name END`

/**
 * SQL for an org's display name: "Java House (former advertiser)" once the org
 * is retired (advertiser_orgs.deleted_at), NULL when the join found no org —
 * callers fall back to DELETED_ORG. Mirrors orgDisplayName in ops-contracts.
 */
export const orgLabelSql = (alias: string) =>
  `CASE WHEN ${alias}.deleted_at IS NOT NULL THEN ${alias}.name || ' (former advertiser)' ELSE ${alias}.name END`

/** A wallet with no activity for this long is shown as inactive. */
export const INACTIVE_AFTER_DAYS = 60

/** One set of payout status words for the Payouts tab and the payout run dialog. */
const PAYOUT_STATUS: Record<string, { label: string; tone: "good" | "warning" | "serious" | "neutral" }> = {
  settled: { label: "Settled", tone: "good" },
  pending: { label: "Pending", tone: "warning" },
  processing: { label: "Sending", tone: "neutral" },
  failed: { label: "Failed", tone: "serious" },
  reversed: { label: "Reversed", tone: "serious" },
}
export const payoutStatus = (status: string) => PAYOUT_STATUS[status] ?? { label: status, tone: "neutral" as const }
