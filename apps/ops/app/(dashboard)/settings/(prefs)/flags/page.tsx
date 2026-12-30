import { redirect } from "next/navigation"

import { PlatformFlagsView } from "@/components/settings/platform-flags-view"
import { requireOpsPermission } from "@/lib/auth"

export const metadata = { title: "Flags" }

export default async function PlatformFlagsPage() {
  try {
    await requireOpsPermission("flags")
  } catch {
    redirect("/overview")
  }

  return <PlatformFlagsView />
}
