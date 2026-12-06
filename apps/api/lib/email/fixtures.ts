import type { ReactElement } from "react"

import { CampaignDecision } from "@/lib/email/templates/CampaignDecision"

export type EmailFixture = {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  component: (props: any) => ReactElement
  props: Record<string, unknown>
  /** String props that carry meaning (enums, ids) and must not be replaced
   * with hostile text by the all-emails guard test. */
  keep?: readonly string[]
}

const LONG_NAME = "Nairobi Festive Season Mega Launch Week for the Kilimani and Westlands Corridor Taxi-Top Screens 2026 Edition Extended"
const UNBROKEN = "averyveryverylongcampaignnamewithnospacesatallthatwouldoverflowasmallphonescreen1234567890"

/** Sample props for every email, used by the preview page and the guard tests.
 * Each template also gets a worst-case entry: 120-character names, missing
 * optional fields, and unbroken strings. */
export const emailFixtures: Record<string, EmailFixture> = {
  "CampaignDecision.approved": {
    component: CampaignDecision,
    props: { name: "Amina", campaignName: "Safaricom Festive Push", campaignId: 42, decision: "approved", reason: null },
    keep: ["decision"],
  },
  "CampaignDecision.approved-with-notes": {
    component: CampaignDecision,
    props: { name: "Amina", campaignName: "Safaricom Festive Push", campaignId: 42, decision: "approved", reason: "Creative looks great. We booked the Westlands loop first." },
    keep: ["decision"],
  },
  "CampaignDecision.changes_requested": {
    component: CampaignDecision,
    props: { name: "Amina", campaignName: "Kilimani Launch Week", campaignId: 42, decision: "changes_requested", reason: "Creative is 4:3 — the taxi top needs 3:1 artwork." },
    keep: ["decision"],
  },
  "CampaignDecision.rejected": {
    component: CampaignDecision,
    props: { name: "Amina", campaignName: "Kilimani Launch Week", campaignId: 42, decision: "rejected", reason: "Out of inventory for that window." },
    keep: ["decision"],
  },
  "CampaignDecision.worst-case": {
    component: CampaignDecision,
    props: { name: UNBROKEN, campaignName: LONG_NAME, campaignId: 9999999, decision: "changes_requested", reason: `${UNBROKEN} ${LONG_NAME}` },
    keep: ["decision"],
  },
}
