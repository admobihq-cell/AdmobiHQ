import { Suspense } from "react"
import { redirect } from "next/navigation"

import { PageHero } from "@/components/ui/page-hero"
import { Skeleton } from "@workspace/ui/components/skeleton"
import { CampaignsBoardBodySkeleton } from "./campaigns-board"
import { CampaignsView } from "./campaigns-view"
import { CAMPAIGNS_PAGE } from "@/lib/entity-pages"
import { listCampaigns } from "@/lib/queries/entities"
import { requireOpsPermission } from "@/lib/auth"

export default async function CampaignsPage() {
  try {
    await requireOpsPermission("campaigns")
  } catch {
    redirect("/overview")
  }

  return (
    // Board is the default layout, so the wait looks like the board (a saved Table choice
    // is only known after mount).
    <Suspense
      fallback={
        <div className="flex flex-1 flex-col gap-6">
          <PageHero
            title={CAMPAIGNS_PAGE.title}
            description={CAMPAIGNS_PAGE.description}
            actions={<Skeleton className="h-9 w-40 rounded-lg" />}
          />
          <CampaignsBoardBodySkeleton />
        </div>
      }
    >
      <CampaignsPageContent />
    </Suspense>
  )
}

async function CampaignsPageContent() {
  const initialData = await listCampaigns()
  return <CampaignsView initialData={initialData} />
}
