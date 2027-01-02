import { Suspense } from "react"
import { redirect } from "next/navigation"

import { parseOutreachParams } from "@workspace/ops-contracts"

import { EntityPageChrome } from "@/components/entity/entity-page-chrome"
import { AnnouncementsView } from "./announcements-view"
import { ANNOUNCEMENTS_PAGE } from "@/lib/entity-pages"
import { listAnnouncementBroadcasts } from "@/lib/queries/entities"
import { requireOpsPermission } from "@/lib/auth"

export default async function AnnouncementsPage({
  searchParams,
}: {
  searchParams: Promise<{ orgs?: string; intent?: string; view?: string }>
}) {
  const params = await searchParams
  // The Pictures tab became the Media Manager. It checks its own permission.
  if (params.view === "pictures") redirect("/media")
  try {
    await requireOpsPermission("announcements")
  } catch {
    redirect("/overview")
  }

  return (
    <Suspense fallback={<EntityPageChrome {...ANNOUNCEMENTS_PAGE} loading />}>
      <AnnouncementsPageContent prefill={parseOutreachParams(params)} view={params.view} />
    </Suspense>
  )
}

async function AnnouncementsPageContent({ prefill, view }: { prefill: ReturnType<typeof parseOutreachParams>; view?: string }) {
  const initialData = await listAnnouncementBroadcasts()
  return <AnnouncementsView initialData={initialData} initialOrgIds={prefill.orgIds} initialIntent={prefill.intent} initialView={view} />
}
