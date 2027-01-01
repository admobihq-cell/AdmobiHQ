import { Suspense } from "react"
import { notFound } from "next/navigation"

import { CampaignDetailView } from "@/components/campaigns/campaign-detail-view"
import { CampaignDetailSkeleton } from "@/components/skeletons/campaign-detail-skeleton"
import { getPlatformFlags } from "@/lib/flags"

export const metadata = { title: "Campaign details" }

export default async function CampaignDetailPage({
  params,
}: {
  params: Promise<{ id: string }>
}) {
  const { id } = await params
  const campaignId = Number(id)
  // Campaign ids are numeric now that campaigns live in the database; a
  // non-numeric path segment can never match one.
  if (!Number.isFinite(campaignId) || campaignId <= 0) notFound()
  const flags = await getPlatformFlags()
  return (
    // The view reads ?copy= with useSearchParams, which needs a boundary here.
    <Suspense fallback={<CampaignDetailSkeleton />}>
      <CampaignDetailView id={campaignId} replaceArtwork={flags.has("artwork_changes")} copies={flags.has("campaign_copies")} />
    </Suspense>
  )
}
