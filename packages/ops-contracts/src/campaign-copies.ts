import { z } from "zod"

import { nairobiDay } from "./analytics"
import type { CampaignDto } from "./types"

/** Extend and add budget make a campaign linked to the original; a duplicate stands alone. */
export const CAMPAIGN_COPY_MODES = ["duplicate", "extend", "add_budget"] as const
export type CampaignCopyMode = (typeof CAMPAIGN_COPY_MODES)[number]

/** `campaigns.continues_mode`: how a linked campaign came about. */
export type LinkedCampaignMode = Exclude<CampaignCopyMode, "duplicate">

export const CAMPAIGN_COPY_LABELS: Record<CampaignCopyMode, string> = {
  duplicate: "Duplicate",
  extend: "Extend",
  add_budget: "Add budget",
}

export const campaignCopySchema = z.strictObject({ mode: z.enum(CAMPAIGN_COPY_MODES) })
export type CampaignCopyInput = z.infer<typeof campaignCopySchema>

/** What can be copied from this campaign today. The API enforces the same rules. */
export function campaignCopyModes(
  campaign: Pick<CampaignDto, "status" | "starts_on" | "ends_on">,
  today: string = nairobiDay(new Date()),
): CampaignCopyMode[] {
  const running = campaign.status === "approved" && !!campaign.starts_on && !!campaign.ends_on && campaign.ends_on >= today
  return running ? ["duplicate", "extend", "add_budget"] : ["duplicate"]
}

export type CampaignCopyDto = {
  /** The new draft, or the linked draft already open. */
  campaign: CampaignDto
  /** True when an open linked draft was handed back instead of making a second one. */
  existing: boolean
  /** What couldn't be copied or no longer fits, as sentences to show. The draft is kept. */
  warnings: string[]
}

/** One campaign in a linked group. Reach is never added up across campaigns. */
export type LinkedCampaignDto = {
  id: number
  name: string
  status: string
  startsOn: string | null
  endsOn: string | null
  playsBooked: number | null
  /** Null without `billing:read`. */
  spentKes: number | null
}

/** Totals over a campaign and everything linked to it. */
export type LinkedTotalsDto = { playsBooked: number | null; spentKes: number | null }
