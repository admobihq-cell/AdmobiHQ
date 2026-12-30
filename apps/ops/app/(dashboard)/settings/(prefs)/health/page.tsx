import { redirect } from "next/navigation"

import { SystemHealthView } from "@/components/settings/system-health-view"
import { requireOpsAdmin } from "@/lib/auth"

export const metadata = { title: "Health" }

export default async function HealthPage() {
  try {
    await requireOpsAdmin()
  } catch {
    redirect("/overview")
  }

  return <SystemHealthView />
}
