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
  searchParams: Promise<{ orgs?: string; intent?: string }>
}) {
  try {
    await requireOpsPermission("announcements")
  } catch {
    redirect("/overview")
  }

  return (
    <Suspense fallback={<EntityPageChrome {...ANNOUNCEMENTS_PAGE} loading />}>
      <AnnouncementsPageContent prefill={parseOutreachParams(await searchParams)} />
    </Suspense>
  )
}

async function AnnouncementsPageContent({ prefill }: { prefill: ReturnType<typeof parseOutreachParams> }) {
  const initialData = await listAnnouncementBroadcasts()
  return <AnnouncementsView initialData={initialData} initialOrgIds={prefill.orgIds} initialIntent={prefill.intent} />
}
