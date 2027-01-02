import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import type {
  CampaignCreateInput,
  CampaignDto,
  CampaignUpdateInput,
} from "@workspace/ops-contracts"

import { ANALYTICS_QUERY_KEY } from "@/lib/analytics-client"
import { useTokenGetter } from "@/lib/auth/use-token-getter"
import {
  attachMediaAsset,
  createCampaign,
  deleteCampaign,
  withdrawCampaign,
  deleteCreative,
  downloadFile,
  getCampaign,
  getSlots,
  listCampaigns,
  submitCampaign,
  updateCampaign,
  uploadCreative,
  type CampaignApiError,
  type PickedCreative,
} from "@/lib/campaigns-client"
import { MEDIA_QUERY_KEY } from "@/lib/media-client"

/**
 * Single source of truth for the campaign list, the detail screen, and the
 * calendar — mirrors apps/customer-web/lib/use-campaigns.ts against the same
 * endpoints. Mutations invalidate list and detail together, so a reschedule
 * shows up on the list without a manual refetch.
 *
 * Unlike the web hooks, nothing here raises a toast: this app has no toast
 * library and isn't getting one. Callers render `mutation.error` through
 * LoadError instead, which is why formatCampaignError lives here rather
 * than in each screen.
 */

export const CAMPAIGNS_QUERY_KEY = ["customer-campaigns"] as const
export const detailKey = (id: number) => ["customer-campaign", id] as const

/** The submit route answers 400 with `issues.missingFields` /
 * `issues.missingCreatives`. Naming what's still missing is the whole value of
 * that response, so don't flatten it to "incomplete". */
export function formatCampaignError(error: unknown): string {
  if (!error) return ""
  const issues = (error as CampaignApiError).issues as
    | { missingFields?: string[]; missingCreatives?: string[] }
    | undefined
  const missing = [
    ...(issues?.missingFields ?? []).map((field) => field.replace(/_/g, " ")),
    ...(issues?.missingCreatives ?? []).map((panel) => `creative for ${panel}`),
  ]
  if (missing.length > 0) return `Still needed: ${missing.join(", ")}`
  return error instanceof Error ? error.message : "Something went wrong"
}

export function useCampaigns() {
  const getToken = useTokenGetter()
  return useQuery({
    queryKey: CAMPAIGNS_QUERY_KEY,
    queryFn: () => listCampaigns(getToken),
  })
}

/** `fresh` reloads on opening even when the saved copy looks recent, for a screen that edits it. */
export function useCampaign(id: number | null, { fresh = false } = {}) {
  const getToken = useTokenGetter()
  return useQuery({
    queryKey: detailKey(id ?? 0),
    queryFn: () => getCampaign(getToken, id!),
    enabled: id != null,
    refetchOnMount: fresh ? "always" : true,
  })
}

/** What's free to book. A guide while planning: submitting checks again. */
export function useSlots(query: { market: string | null; from: string; to: string; campaignId: number | null }) {
  const getToken = useTokenGetter()
  const { market, from, to, campaignId } = query
  return useQuery({
    queryKey: ["customer-slots", market, from, to, campaignId],
    queryFn: () => getSlots(getToken, { market: market!, from, to, campaignId }),
    enabled: Boolean(market && from && to && from <= to),
    staleTime: 30_000,
  })
}

/** Anything that changes a campaign can change where it sits in a filter or on
 * the calendar, so list and detail always invalidate together. */
export function useInvalidate() {
  const queryClient = useQueryClient()
  return (id?: number) => {
    void queryClient.invalidateQueries({ queryKey: CAMPAIGNS_QUERY_KEY })
    // Submitting holds budget and withdrawing frees it; creatives change a file's "used in".
    void queryClient.invalidateQueries({ queryKey: ANALYTICS_QUERY_KEY })
    void queryClient.invalidateQueries({ queryKey: MEDIA_QUERY_KEY })
    if (id != null) void queryClient.invalidateQueries({ queryKey: detailKey(id) })
  }
}

export function useCreateCampaign() {
  const getToken = useTokenGetter()
  const invalidate = useInvalidate()
  return useMutation({
    mutationFn: (data: CampaignCreateInput) => createCampaign(getToken, data),
    onSuccess: (campaign) => invalidate(campaign.id),
  })
}

export function useUpdateCampaign() {
  const getToken = useTokenGetter()
  const invalidate = useInvalidate()
  return useMutation({
    mutationFn: ({ id, data }: { id: number; data: CampaignUpdateInput }) =>
      updateCampaign(getToken, id, data),
    onSuccess: (campaign) => invalidate(campaign.id),
  })
}

export function useDeleteCampaign() {
  const getToken = useTokenGetter()
  const invalidate = useInvalidate()
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (id: number) => deleteCampaign(getToken, id),
    onSuccess: (_, id) => {
      // Off the list at once: on a slow connection it would sit there, still tappable, until the refresh.
      queryClient.setQueryData<CampaignDto[]>(CAMPAIGNS_QUERY_KEY, (list) => list?.filter((c) => c.id !== id))
      invalidate()
    },
  })
}

export function useWithdrawCampaign() {
  const getToken = useTokenGetter()
  const invalidate = useInvalidate()
  return useMutation({
    mutationFn: (id: number) => withdrawCampaign(getToken, id),
    onSuccess: (campaign) => invalidate(campaign.id),
  })
}

export function useSubmitCampaign() {
  const getToken = useTokenGetter()
  const invalidate = useInvalidate()
  return useMutation({
    mutationFn: (id: number) => submitCampaign(getToken, id),
    onSuccess: (campaign) => invalidate(campaign.id),
  })
}

export function useUploadCreative(campaignId: number) {
  const getToken = useTokenGetter()
  const invalidate = useInvalidate()
  return useMutation({
    mutationFn: (file: PickedCreative) => uploadCreative(getToken, campaignId, file),
    onSuccess: () => invalidate(campaignId),
  })
}

/** Attaches a file from the Media Manager instead of uploading it again. */
export function useAttachMedia(campaignId: number) {
  const getToken = useTokenGetter()
  const invalidate = useInvalidate()
  return useMutation({
    mutationFn: (mediaAssetId: number) => attachMediaAsset(getToken, campaignId, mediaAssetId),
    onSuccess: () => invalidate(campaignId),
  })
}

export function useDeleteCreative(campaignId: number) {
  const getToken = useTokenGetter()
  const invalidate = useInvalidate()
  return useMutation({
    mutationFn: (creativeId: number) => deleteCreative(getToken, campaignId, creativeId),
    onSuccess: () => invalidate(campaignId),
  })
}

/** Generated PDFs and CSV exports, shared through the OS sheet. One hook for
 * all: only the path and the filename differ, and they
 * want the same pending/error handling. Errors render through
 * LoadError at the call site, like every other mutation here. */
export function useDownloadFile() {
  const getToken = useTokenGetter()
  return useMutation({
    mutationFn: ({ path, filename }: { path: string; filename: string }) =>
      downloadFile(getToken, path, filename),
  })
}

export type { CampaignDto }
