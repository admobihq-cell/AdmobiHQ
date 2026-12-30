import { Suspense } from "react"
import { redirect } from "next/navigation"

import { EntityPageChrome } from "@/components/entity/entity-page-chrome"
import { LeadsView } from "./leads-view"
import { LEADS_PAGE } from "@/lib/entity-pages"
import { listLeads } from "@/lib/queries/entities"
import { requireOpsPermission } from "@/lib/auth"

export default async function LeadsPage() {
  let access
  try {
    access = await requireOpsPermission("leads")
  } catch {
    redirect("/overview")
  }

  return (
    <Suspense fallback={<EntityPageChrome {...LEADS_PAGE} loading />}>
      <LeadsPageContent canBook={access.role === "admin" || access.permissions.includes("campaigns")} />
    </Suspense>
  )
}

async function LeadsPageContent({ canBook }: { canBook: boolean }) {
  const initialData = await listLeads()
  return <LeadsView initialData={initialData} canBook={canBook} />
}
