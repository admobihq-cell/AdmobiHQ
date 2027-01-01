"use client"

import { useAuth } from "@clerk/nextjs"

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { toast } from "sonner"
import type { CampaignCreateInput, CampaignDto, CampaignUpdateInput } from "@workspace/ops-contracts"

import {
  attachMediaAsset,
  checkoutCampaign,
  createCampaign,
  deleteCampaign,
  withdrawCampaign,
  deleteCreative,
  downloadCampaignPdf,
  getCampaign,
  getSlots,
  listCampaigns,
  submitCampaign,
  updateCampaign,
  uploadCreative,
} from "@/lib/campaigns-client"
import { ANALYTICS_QUERY_KEY } from "@/lib/analytics-client"
import { MEDIA_QUERY_KEY } from "@/lib/media-client"
import { useResetOnReturn } from "@/lib/use-reset-on-return"

/**
 * Single source of truth for the campaign list, the detail page, and the
 * calendar. Mutations invalidate both keys, so a reschedule dragged on the
 * calendar shows up on the list without a reload.
 *
 * Error toasts live here rather than in each caller: every campaign mutation
 * wants the same "tell the user it failed" behaviour, and centralizing it
 * means a new call site can't forget.
 */

export const CAMPAIGNS_QUERY_KEY = ["customer-campaigns"] as const
export const detailKey = (id: number) => ["customer-campaign", id] as const

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : "Something went wrong"
}

/** The load failed for a reason that may pass (network, 5xx), so "not found" would be a wrong answer. */
export function loadFailedForNow(error: unknown): boolean {
  return error != null && (error as { status?: number }).status !== 404
}

export function useCampaigns() {
  const { getToken } = useAuth()
  return useQuery({
    queryKey: CAMPAIGNS_QUERY_KEY,
    queryFn: () => listCampaigns(getToken),
  })
}

export function useCampaign(id: number | null) {
  const { getToken } = useAuth()
  return useQuery({
    queryKey: detailKey(id ?? 0),
    queryFn: () => getCampaign(getToken, id!),
    enabled: id != null,
  })
}

export const SLOTS_QUERY_KEY = ["customer-slots"] as const

/** What's free to book. A guide while planning: submitting checks again. */
export function useSlots(query: { market: string | null; from: string; to: string; campaignId: number | null }) {
  const { getToken } = useAuth()
  const { market, from, to, campaignId } = query
  return useQuery({
    queryKey: [...SLOTS_QUERY_KEY, market, from, to, campaignId],
    queryFn: () =>
      getSlots(getToken, { market: market!, from, to, ...(campaignId ? { campaignId: String(campaignId) } : {}) }),
    enabled: Boolean(market && from && to && from <= to),
    staleTime: 30_000,
  })
}

/** Invalidate list + detail together. Anything that changes a campaign can
 * change where it sits in a filter or on the calendar. */
export function useInvalidate() {
  const queryClient = useQueryClient()
  return (id?: number, saved?: CampaignDto) => {
    // The wizard opens from this copy: an old one would write its values back over newer ones,
    // and none at all would swap the wizard for a skeleton in the middle of typing.
    if (id != null && saved) queryClient.setQueryData(detailKey(id), saved)
    void queryClient.invalidateQueries({ queryKey: CAMPAIGNS_QUERY_KEY })
    // Uploading, attaching, removing or deleting changes which library files
    // are in use.
    void queryClient.invalidateQueries({ queryKey: MEDIA_QUERY_KEY })
    if (id != null) void queryClient.invalidateQueries({ queryKey: detailKey(id) })
  }
}

export function useCreateCampaign() {
  const { getToken } = useAuth()
  const invalidate = useInvalidate()
  return useMutation({
    mutationFn: (data: CampaignCreateInput) => createCampaign(getToken, data),
    onSuccess: (campaign) => invalidate(campaign.id, campaign),
    onError: (error) => toast.error(messageOf(error)),
  })
}

export function useUpdateCampaign() {
  const { getToken } = useAuth()
  const invalidate = useInvalidate()
  return useMutation({
    mutationFn: ({ id, data }: { id: number; data: CampaignUpdateInput }) =>
      updateCampaign(getToken, id, data),
    onSuccess: (campaign) => invalidate(campaign.id, campaign),
    onError: (error) => toast.error(messageOf(error)),
  })
}

export function useDeleteCampaign() {
  const { getToken } = useAuth()
  const invalidate = useInvalidate()
  return useMutation({
    mutationFn: (id: number) => deleteCampaign(getToken, id),
    onSuccess: () => {
      invalidate()
      toast.success("Campaign deleted")
    },
    onError: (error) => toast.error(messageOf(error)),
  })
}

export function useWithdrawCampaign() {
  const queryClient = useQueryClient()
  const { getToken } = useAuth()
  const invalidate = useInvalidate()
  return useMutation({
    mutationFn: (id: number) => withdrawCampaign(getToken, id),
    onSuccess: (campaign) => {
      invalidate(campaign.id)
      void queryClient.invalidateQueries({ queryKey: ANALYTICS_QUERY_KEY })
      toast.success("Campaign withdrawn. Its budget is back in your balance.")
    },
    onError: (error) => toast.error(messageOf(error)),
  })
}

export function useSubmitCampaign() {
  const queryClient = useQueryClient()
  const { getToken } = useAuth()
  const invalidate = useInvalidate()
  return useMutation({
    mutationFn: (id: number) => submitCampaign(getToken, id),
    onSuccess: (campaign) => {
      invalidate(campaign.id)
      // The budget is held from now on, so the balance changed.
      void queryClient.invalidateQueries({ queryKey: ANALYTICS_QUERY_KEY })
      toast.success("Submitted for review")
    },
    onError: (error) => {
      // 402: the balance doesn't cover the budget; the wizard switches to "Pay and submit".
      if ((error as { status?: number }).status === 402) return
      // The submit route returns { missingFields, missingCreatives } under
      // `issues`; name what's missing instead of a bare "incomplete".
      const issues = (error as { issues?: { missingFields?: string[]; missingCreatives?: string[] } })
        .issues
      const missing = [
        ...(issues?.missingFields ?? []).map((f) => f.replace(/_/g, " ")),
        ...(issues?.missingCreatives ?? []).map((panel) => `creative for ${panel}`),
      ]
      toast.error(missing.length > 0 ? `Still needed: ${missing.join(", ")}` : messageOf(error))
    },
  })
}

/** Starts a Paystack checkout and leaves the page for it. */
export function useCheckoutCampaign() {
  const { getToken } = useAuth()
  const checkout = useMutation({
    mutationFn: (id: number) => checkoutCampaign(getToken, id),
    onSuccess: ({ authorizationUrl }) => window.location.assign(authorizationUrl),
    onError: (error) => toast.error(messageOf(error)),
  })
  useResetOnReturn(checkout.reset)
  return checkout
}

export function useAttachMediaAsset(campaignId: number) {
  const { getToken } = useAuth()
  const invalidate = useInvalidate()
  return useMutation({
    mutationFn: (mediaAssetId: number) => attachMediaAsset(getToken, campaignId, mediaAssetId),
    onSuccess: (creative) => {
      invalidate(campaignId)
      if (creative.warning) toast.warning(creative.warning)
    },
    onError: (error) => toast.error(messageOf(error)),
  })
}

export function useUploadCreative(campaignId: number) {
  const { getToken } = useAuth()
  const invalidate = useInvalidate()
  return useMutation({
    mutationFn: (file: File) => uploadCreative(getToken, campaignId, file),
    onSuccess: (creative) => {
      invalidate(campaignId)
      // A warning means the file saved but may look soft on the panel — say
      // so without implying failure.
      if (creative.warning) toast.warning(creative.warning)
    },
    onError: (error) => toast.error(messageOf(error)),
  })
}

export function useDeleteCreative(campaignId: number) {
  const { getToken } = useAuth()
  const invalidate = useInvalidate()
  return useMutation({
    mutationFn: (creativeId: number) => deleteCreative(getToken, campaignId, creativeId),
    onSuccess: () => invalidate(campaignId),
    onError: (error) => toast.error(messageOf(error)),
  })
}

/** Generated PDFs — the calendar's budget statement and a campaign's proof of
 * play. One hook for both: the only difference is the path and the filename,
 * and they want identical pending/error handling. */
export function useDownloadPdf() {
  const { getToken } = useAuth()
  return useMutation({
    mutationFn: ({ path, filename }: { path: string; filename: string }) =>
      downloadCampaignPdf(getToken, path, filename),
    onError: (error) => toast.error(messageOf(error)),
  })
}

export type { CampaignDto }
