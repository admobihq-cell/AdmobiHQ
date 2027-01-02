import { Suspense } from "react"
import { redirect } from "next/navigation"

import { OPS_MEDIA_PERMISSIONS } from "@workspace/ops-contracts"

import { OpsMediaView } from "@/components/media/ops-media-view"
import { requireOpsPermission } from "@/lib/auth"

import MediaLoading from "./loading"

export const metadata = { title: "Media Manager" }

export default async function MediaPage() {
  try {
    await requireOpsPermission(OPS_MEDIA_PERMISSIONS)
  } catch {
    redirect("/overview")
  }
  return (
    // The view reads ?view= with useSearchParams, which needs a boundary here.
    <Suspense fallback={<MediaLoading />}>
      <OpsMediaView />
    </Suspense>
  )
}
