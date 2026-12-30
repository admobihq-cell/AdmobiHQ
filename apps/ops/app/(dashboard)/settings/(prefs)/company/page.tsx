import { redirect } from "next/navigation"

import { CompanyView } from "@/components/settings/company-view"
import { requireOpsAdmin } from "@/lib/auth"

export const metadata = { title: "Company & billing" }

export default async function CompanyPage() {
  try {
    await requireOpsAdmin()
  } catch {
    redirect("/overview")
  }

  return <CompanyView />
}
