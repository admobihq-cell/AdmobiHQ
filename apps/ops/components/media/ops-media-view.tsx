"use client"

import { MediaManager } from "@workspace/ui/components/media/media-manager"

import { useCreateOpsMediaFolder, useUploadOpsMedia } from "@/lib/use-ops-media"

import { OpsMediaGrid } from "./ops-media-grid"

export function OpsMediaView() {
  return (
    <MediaManager
      intro="The team's own files, for messages and bookings. Advertisers never see them."
      canWrite
      upload={useUploadOpsMedia()}
      createFolder={useCreateOpsMediaFolder()}
      grid={OpsMediaGrid}
    />
  )
}
