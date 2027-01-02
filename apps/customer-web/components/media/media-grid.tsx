"use client"

import { useAuth } from "@clerk/nextjs"

import { checkCreativeForFormat, type CampaignFormat, type MediaAssetDto } from "@workspace/ops-contracts"

import { useBlockedReason } from "@workspace/ui/components/account-restriction"
import {
  MediaGrid as SharedMediaGrid,
  useMediaBrowser,
  type MediaCheck,
  type MediaView,
} from "@workspace/ui/components/media/media-grid"
import { BlobPreview } from "@/components/media/blob-preview"
import { fetchMediaBlob } from "@/lib/media-client"
import {
  useDeleteMedia,
  useDeleteMediaFolder,
  useMedia,
  useMediaFolders,
  useMoveMedia,
  useRenameMedia,
  useRenameMediaFolder,
  useToggleMediaStar,
} from "@/lib/use-media"
import { useOrgPermissions } from "@/lib/use-org"

/** Present when the grid is a picker for one campaign's creative step. */
export type MediaSelection = {
  /** The campaign's panel format — drives each file's fit badge. */
  format: CampaignFormat
  /** Files already on the campaign. */
  attachedAssetIds: number[]
  /** File currently being attached, so its button can show progress. */
  pendingAssetId: number | null
  onSelect: (asset: MediaAssetDto) => void
}

const FIT_LABELS = { ok: "Ready for campaign", warn: "May look soft", fail: "Wrong shape" }

/** Same rule the API applies on attach, so the badge never promises a file the
 * server will refuse. Unknown dimensions pass, as they do server-side. */
function fitFor(asset: MediaAssetDto, format: CampaignFormat): MediaCheck {
  const level =
    asset.width == null || asset.height == null
      ? "ok"
      : checkCreativeForFormat(format, asset.width, asset.height).level
  return { level, label: FIT_LABELS[level] }
}

function inUse({ name, campaigns }: MediaAssetDto): string | null {
  if (campaigns.length === 0) return null
  const names = campaigns.map((campaign) => campaign.name).join(", ")
  return `\u201c${name}\u201d is used by ${names}. Remove it from ${campaigns.length === 1 ? "that campaign" : "those campaigns"} before deleting it.`
}

/** The organization's files in the shared grid: the Media page, or a campaign's picker with `selection`. */
export function MediaGrid({
  selection,
  folderId,
  onFolderChange,
  ...page
}: {
  selection?: MediaSelection
  view?: MediaView
  /** Omit to hide the grid/list toggle. */
  onViewChange?: (view: MediaView) => void
  /** See useMediaBrowser. */
  folderId?: number | null
  onFolderChange?: (folderId: number | null) => void
  /** Offered from the empty state. */
  onUpload?: () => void
}) {
  const { getToken } = useAuth()
  const { can } = useOrgPermissions()
  const canWrite = useBlockedReason() === null && !selection && can("media:write")
  const browser = useMediaBrowser(useMediaFolders().data, { folderId, onFolderChange })

  return (
    <SharedMediaGrid
      {...page}
      browser={browser}
      canWrite={canWrite}
      source={{
        list: useMedia(browser.params),
        rename: useRenameMedia(),
        move: useMoveMedia(),
        remove: useDeleteMedia(),
        star: useToggleMediaStar(),
        renameFolder: useRenameMediaFolder(),
        removeFolder: useDeleteMediaFolder(),
        usedHeading: "Used in campaigns",
        emptyText: "Upload a creative once and reuse it on any campaign.",
        everyone: "everyone in your organization",
        countUses: (asset) => asset.campaigns.length,
        inUse,
        preview: (asset, options) => (
          <BlobPreview
            queryKey={["media-asset-blob", asset.id]}
            load={() => fetchMediaBlob(getToken, asset.id)}
            isVideo={asset.resource_type === "video"}
            alt={asset.name}
            {...options}
          />
        ),
      }}
      selection={
        selection && {
          check: (asset) => fitFor(asset, selection.format),
          addedIds: selection.attachedAssetIds,
          pendingId: selection.pendingAssetId,
          onSelect: selection.onSelect,
        }
      }
    />
  )
}
