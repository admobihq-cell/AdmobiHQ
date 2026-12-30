import { redirect } from "next/navigation"

import { LastChanged } from "@/components/settings/last-changed"
import { requireOpsAdmin } from "@/lib/auth"
import { listIntegrations } from "@/lib/queries/integrations"

import { IntegrationsView } from "./integrations-view"

export const metadata = { title: "Integrations" }

export default async function IntegrationsPage() {
  let access: Awaited<ReturnType<typeof requireOpsAdmin>>
  try {
    access = await requireOpsAdmin()
  } catch {
    redirect("/overview")
  }

  const integrations = await listIntegrations()
  const latest = [...integrations].sort((a, b) => b.updated_at.localeCompare(a.updated_at))[0]
  return (
    <div className="space-y-6">
      <IntegrationsView integrations={integrations} />
      <LastChanged
        email={latest?.updated_by_email ?? null}
        at={latest ? new Date(latest.updated_at) : null}
        canSeeActivity={access.role === "admin"}
      />
    </div>
  )
}
