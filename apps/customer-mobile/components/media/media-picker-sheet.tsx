import { useState } from "react"
import { View } from "react-native"
import { Button, Card, EmptyState, IconButton, LoadError, Pill, Sheet, Text, radii, type, useUi } from "@workspace/mobile-ui"
import { checkCreativeDimensions, type CreativeSpec, type MediaAssetDto } from "@workspace/ops-contracts"

import { SkeletonMediaChoices } from "@/components/app/skeleton"
import { ArtworkViewer } from "@/components/media/artwork-viewer"
import { MediaImage } from "@/components/media/media-image"
import { SearchField } from "@/components/ui/search-field"
import { mediaFileUrl } from "@/lib/media-client"
import { useDebounced } from "@/lib/use-debounced"
import { formatCampaignError } from "@/lib/use-campaigns"
import { useMedia } from "@/lib/use-media"

/** Same rule the API applies on attach. Unknown dimensions pass, as they do there. */
function fitFor(asset: MediaAssetDto, spec: CreativeSpec) {
  if (asset.width == null || asset.height == null) return "ok"
  return checkCreativeDimensions(spec, asset.width, asset.height).level
}

/** Pick a file already in the Media Library for one panel of a campaign. */
export function MediaPickerSheet({
  spec,
  attachedIds,
  pendingId,
  error,
  onPick,
  onClose,
}: {
  spec: CreativeSpec
  attachedIds: number[]
  pendingId: number | null
  error: unknown
  onPick: (asset: MediaAssetDto) => void
  onClose: () => void
}) {
  const ui = useUi()
  const [search, setSearch] = useState("")
  const [page, setPage] = useState(1)
  const [viewing, setViewing] = useState<MediaAssetDto | null>(null)
  const q = useDebounced(search.trim(), 300)
  const query = useMedia({ page, search: q, filter: "all", sort: "newest", folderId: null })
  const items = query.data?.items ?? []

  return (
    <Sheet visible onClose={onClose} title={`${spec.aspectLabel} from your library`}>
      <SearchField
        value={search}
        onChange={(v) => {
          setSearch(v)
          setPage(1)
        }}
        placeholder="Search files"
        label="Search files by name"
      />
      {error ? <LoadError message={formatCampaignError(error)} /> : null}
      {query.error ? <LoadError message={formatCampaignError(query.error)} onRetry={() => void query.refetch()} saved={Boolean(query.data)} /> : null}
      {query.isPending ? (
        <SkeletonMediaChoices />
      ) : items.length === 0 && !query.error ? (
        <EmptyState
          icon="image"
          title={q ? "Nothing matches" : "No files yet"}
          detail={q ? "Try another name." : "Files you upload are kept here to use again."}
        />
      ) : (
        items.map((asset) => {
          const fit = fitFor(asset, spec)
          const added = attachedIds.includes(asset.id)
          const isVideo = asset.resource_type === "video"
          return (
            <Card key={asset.id}>
              <View style={{ flexDirection: "row", gap: 12, alignItems: "center" }}>
                <MediaImage
                  uri={mediaFileUrl(asset.id)}
                  label={asset.name}
                  isVideo={isVideo}
                  style={{ width: 96, height: 56, borderRadius: radii.tile }}
                />
                <View style={{ flex: 1, gap: 4 }}>
                  <Text style={type.row} numberOfLines={2}>
                    {asset.name}
                  </Text>
                  <Text style={{ ...type.meta, color: ui.muted }}>
                    {asset.width && asset.height ? `${asset.width} × ${asset.height}` : "Size unknown"}
                  </Text>
                  {fit === "ok" ? null : (
                    <Pill tone={fit === "warn" ? "review" : "bad"} label={fit === "warn" ? "May look soft" : "Wrong shape"} />
                  )}
                </View>
                {/* Apart from the button that picks the file, so looking never chooses. */}
                <IconButton
                  icon={isVideo ? "play" : "maximize-2"}
                  label={isVideo ? `Play ${asset.name}` : `See ${asset.name} full screen`}
                  size={44}
                  onPress={() => setViewing(asset)}
                />
              </View>
              {fit === "fail" ? null : (
                <Button
                  kind="secondary"
                  size="medium"
                  label={added ? "Already added" : "Use this file"}
                  disabled={added || pendingId !== null}
                  loading={pendingId === asset.id}
                  onPress={() => onPick(asset)}
                />
              )}
            </Card>
          )
        })
      )}
      {query.data && query.data.totalPages > 1 ? (
        <View style={{ flexDirection: "row", gap: 10 }}>
          <Button kind="secondary" size="medium" label="Previous" disabled={page <= 1} onPress={() => setPage(page - 1)} style={{ flex: 1 }} />
          <Button
            kind="secondary"
            size="medium"
            label="Next"
            disabled={page >= query.data.totalPages}
            onPress={() => setPage(page + 1)}
            style={{ flex: 1 }}
          />
        </View>
      ) : null}
      <ArtworkViewer
        artwork={viewing && { uri: mediaFileUrl(viewing.id), label: viewing.name, isVideo: viewing.resource_type === "video" }}
        onClose={() => setViewing(null)}
      />
    </Sheet>
  )
}
