"use client"

import { MediaManager } from "@workspace/ui/components/media/media-manager"
import { MediaGrid } from "@/components/media/media-grid"
import { useCreateMediaFolder, useUploadMedia } from "@/lib/use-media"
import { useOrgPermissions } from "@/lib/use-org"

export function MediaLibraryView() {
  const { can } = useOrgPermissions()
  return (
    <MediaManager
      intro="Upload a creative once and reuse it on any campaign."
      canWrite={can("media:write")}
      upload={useUploadMedia()}
      createFolder={useCreateMediaFolder()}
      grid={MediaGrid}
    />
  )
}
