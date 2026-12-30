import { redirect } from "next/navigation"

import { PauseSwitchesView } from "@/components/settings/pause-switches-view"
import { requireOpsPermission } from "@/lib/auth"
import { listPauses } from "@/lib/queries/pauses"

export const metadata = { title: "Pause switches" }

export default async function PauseSwitchesPage() {
  let access: Awaited<ReturnType<typeof requireOpsPermission>>
  try {
    access = await requireOpsPermission("flags")
  } catch {
    redirect("/overview")
  }

  return (
    <PauseSwitchesView
      pauses={await listPauses()}
      access={{ role: access.role, permissions: access.permissions }}
    />
  )
}
