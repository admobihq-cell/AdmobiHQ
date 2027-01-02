"use client"

import { useState } from "react"
import { useQuery } from "@tanstack/react-query"
import { Info } from "lucide-react"

import { deleteMediaNote, type OpsMediaAssetDto } from "@workspace/ops-contracts"
import { MediaGrid, useMediaBrowser, type MediaPick, type MediaView } from "@workspace/ui/components/media/media-grid"
import { MediaPreview } from "@workspace/ui/components/media/media-preview"

import { useOpsClient } from "@/lib/ops-client"
import {
  useDeleteOpsMedia,
  useDeleteOpsMediaFolder,
  useOpsMedia,
  useOpsMediaFolders,
  useRenameOpsMediaFolder,
  useStarOpsMedia,
  useUpdateOpsMedia,
} from "@/lib/use-ops-media"

import { MediaDetailsDialog } from "./media-details-dialog"

/** A private file, fetched with the person's own sign-in. `lazy` waits for a click. */
export function OpsMediaPreview({ asset, lazy = false, className }: { asset: OpsMediaAssetDto; lazy?: boolean; className?: string }) {
  const client = useOpsClient()
  const [wanted, setWanted] = useState(!lazy)
  // Outside OPS_MEDIA_KEY: the file itself never changes, so a rename must not fetch it again.
  const query = useQuery({ queryKey: ["ops-media-blob", asset.id], queryFn: () => client.media.file(asset.id), enabled: wanted })
  return (
    <MediaPreview
      blob={query.data}
      failed={query.isError}
      onRetry={() => void query.refetch()}
      onWant={wanted ? undefined : () => setWanted(true)}
      isVideo={asset.resource_type === "video"}
      alt={asset.alt ?? asset.name}
      className={className}
    />
  )
}

/** The team's files in the grid advertisers have: the Media Manager page, or a picker with `selection`. */
export function OpsMediaGrid({
  selection,
  folderId,
  onFolderChange,
  ...page
}: {
  selection?: MediaPick<OpsMediaAssetDto>
  view?: MediaView
  onViewChange?: (view: MediaView) => void
  /** See useMediaBrowser. */
  folderId?: number | null
  onFolderChange?: (folderId: number | null) => void
  onUpload?: () => void
}) {
  const browser = useMediaBrowser(useOpsMediaFolders().data, { folderId, onFolderChange })
  const update = useUpdateOpsMedia()
  const [details, setDetails] = useState<OpsMediaAssetDto | null>(null)

  return (
    <>
      <MediaGrid
        {...page}
        browser={browser}
        canWrite={!selection}
        selection={selection}
        source={{
          list: useOpsMedia(browser.params),
          rename: update,
          move: update,
          remove: useDeleteOpsMedia(),
          star: useStarOpsMedia(),
          renameFolder: useRenameOpsMediaFolder(),
          removeFolder: useDeleteOpsMediaFolder(),
          usedHeading: "In use",
          emptyText: "Upload a file once and use it in messages and bookings.",
          everyone: "everyone on the team",
          countUses: (asset) => asset.used_in.length,
          deleteText: (asset) => `“${asset.name}” will be removed from Media Manager. ${deleteMediaNote(asset)}`,
          preview: (asset, options) => <OpsMediaPreview asset={asset} {...options} />,
          extraAction: { label: "Details", icon: <Info aria-hidden />, onSelect: setDetails },
        }}
      />
      {details ? <MediaDetailsDialog asset={details} onClose={() => setDetails(null)} /> : null}
    </>
  )
}
