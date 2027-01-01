import { z } from "zod"

/** A score this low alerts ops. */
export const LOW_FEEDBACK_SCORE = 2

export const campaignFeedbackSchema = z.strictObject({
  score: z.number().int().min(1).max(5),
  comment: z.string().trim().max(1000).optional(),
})
export type CampaignFeedbackInput = z.infer<typeof campaignFeedbackSchema>

/** The page a feedback link opens. An unknown or expired link is a 404. */
export type PublicCampaignFeedbackDto = { campaignName: string; answered: boolean }

/** An answer, for the ops campaign page. */
export type CampaignFeedbackDto = { id: number; score: number; comment: string | null; submitted_at: string }
