import { useState } from "react"
import { Alert, View } from "react-native"
import { Button, Card, IconButton, LoadError, Notice, Pill, Text, radii, type, useUi } from "@workspace/mobile-ui"
import {
  CREATIVE_FORMATS_LABEL,
  MAX_CREATIVES_PER_CAMPAIGN,
  checkCreativeDimensions,
  creativesForPanel,
  specsForFormat,
  type CampaignCreativeDto,
  type CampaignFormat,
  type CreativeSpec,
  type MediaAssetDto,
} from "@workspace/ops-contracts"

import { ArtworkPreview } from "@/components/media/artwork-viewer"
import { MediaPickerSheet } from "@/components/media/media-picker-sheet"
import { creativeFileUrl } from "@/lib/campaigns-client"
import { MAX_MB, pickCreatives } from "@/lib/pick-creative"
import { formatCampaignError, useAttachMedia, useDeleteCreative, useUploadCreative } from "@/lib/use-campaigns"
import { useOrgPermissions } from "@/lib/use-org"

export const PANEL_NAME: Record<CreativeSpec["format"], string> = { taxi_top: "Taxi top", delivery_bike: "Delivery bike box" }

/** On an approved campaign artwork isn't added or removed, only replaced, and ops checks the new file first. */
export type ReplaceArtwork = { disabled: boolean; onReplace: (creative: CampaignCreativeDto) => void }

function Artwork({
  campaignId,
  creative,
  ratio,
  onRemove,
  replace,
}: {
  campaignId: number
  creative: CampaignCreativeDto
  ratio: number
  /** Absent when the campaign can't be edited. */
  onRemove?: () => void
  replace?: ReplaceArtwork
}) {
  const ui = useUi()
  const name = creative.name
  return (
    <View style={{ gap: 6 }}>
      <View>
        <ArtworkPreview
          uri={creativeFileUrl(campaignId, creative.id)}
          label={name}
          isVideo={creative.resource_type === "video"}
          style={{ width: ratio < 2 ? 168 : "100%", aspectRatio: ratio, borderRadius: radii.tile }}
        />
        {onRemove ? (
          <View style={{ position: "absolute", top: 8, ...(ratio < 2 ? { left: 180 } : { right: 8 }) }}>
            <IconButton icon="x" size={44} label={`Remove ${name}`} tone="card" onPress={onRemove} />
          </View>
        ) : null}
      </View>
      <Text style={{ ...type.meta, color: ui.muted }} numberOfLines={1}>
        {[name, creative.width && creative.height ? `${creative.width} × ${creative.height}` : null].filter(Boolean).join(" · ")}
      </Text>
      {replace ? (
        <Button kind="secondary" size="medium" icon="refresh-cw" label="Replace" accessibilityLabel={`Replace ${name}`} disabled={replace.disabled} onPress={() => replace.onReplace(creative)} />
      ) : null}
    </View>
  )
}

/** One panel's section: what it is, the shape of art it takes, and its own add buttons, so with
 * both panels nobody has to guess which file goes where. The shape check runs against THIS panel. */
function PanelSection({
  campaignId,
  spec,
  creatives,
  disabled,
  atLimit,
  replace,
}: {
  campaignId: number
  spec: CreativeSpec
  /** Every creative on the campaign; this section shows the ones that fit its shape. */
  creatives: CampaignCreativeDto[]
  disabled: boolean
  atLimit: boolean
  replace?: ReplaceArtwork
}) {
  const ui = useUi()
  const { can } = useOrgPermissions()
  const upload = useUploadCreative(campaignId)
  const remove = useDeleteCreative(campaignId)
  const attach = useAttachMedia(campaignId)
  const [problem, setProblem] = useState<string | null>(null)
  const [libraryOpen, setLibraryOpen] = useState(false)

  const mine = creativesForPanel(spec.format, creatives)
  const busy = upload.isPending || remove.isPending

  async function addFromPhone() {
    setProblem(null)
    const picked = await pickCreatives()
    if (picked.problem) setProblem(picked.problem)
    for (const file of picked.files) {
      // The picker already knows the dimensions, so a wrong-shaped file can
      // be refused before spending the user's mobile data on the upload. The
      // server check after upload is still the real gate.
      if (file.width && file.height) {
        const check = checkCreativeDimensions(spec, file.width, file.height)
        if (!check.ok) {
          setProblem(check.message ?? `This file doesn't match the ${spec.label} panel.`)
          continue
        }
      }
      const saved = await upload.mutateAsync(file).catch(() => null)
      // A warning means the file saved but may look soft on the panel.
      if (saved?.warning) setProblem(saved.warning)
    }
  }

  function pickFromLibrary(asset: MediaAssetDto) {
    attach.mutate(asset.id, {
      onSuccess: (saved) => {
        setLibraryOpen(false)
        setProblem(saved.warning)
      },
    })
  }

  function confirmRemove(creative: CampaignCreativeDto) {
    Alert.alert("Remove this artwork?", "It stays in your Media Library, so you can add it again.", [
      { text: "Keep it", style: "cancel" },
      { text: "Remove", style: "destructive", onPress: () => remove.mutate(creative.id) },
    ])
  }

  const error = upload.error ?? remove.error
  return (
    <Card style={{ gap: 12 }}>
      <View style={{ flexDirection: "row", alignItems: "flex-start", gap: 12 }}>
        <View style={{ flex: 1, gap: 2 }}>
          <Text style={type.row}>{PANEL_NAME[spec.format]}</Text>
          <Text style={{ ...type.meta, color: ui.muted }}>
            {spec.aspectLabel} · {spec.recommendedWidthPx} × {spec.recommendedHeightPx} or larger · {spec.sidesLabel.toLowerCase()}
          </Text>
        </View>
        <Pill tone={mine.length > 0 ? "good" : "review"} label={mine.length > 0 ? "Fits" : "Needed"} />
      </View>

      {mine.map((creative) => (
        <Artwork
          key={creative.id}
          campaignId={campaignId}
          creative={creative}
          ratio={spec.aspectRatio}
          onRemove={disabled || busy ? undefined : () => confirmRemove(creative)}
          replace={replace}
        />
      ))}

      {disabled || atLimit ? null : (
        <View style={{ gap: 8 }}>
          <Button
            sends
            kind={mine.length > 0 ? "secondary" : "primary"}
            size="medium"
            icon="plus"
            label={mine.length > 0 ? "Add another from this phone" : "Add from this phone"}
            loading={upload.isPending}
            disabled={busy}
            onPress={() => void addFromPhone()}
          />
          {can("media:read") ? (
            <Button
              kind="secondary"
              size="medium"
              icon="image"
              label="Choose from Media Library"
              disabled={busy}
              onPress={() => {
                attach.reset()
                setLibraryOpen(true)
              }}
            />
          ) : null}
          {upload.isPending ? (
            <Text style={{ ...type.meta, color: ui.muted }} accessibilityLiveRegion="polite">
              Uploading. Keep the app open until it finishes.
            </Text>
          ) : null}
        </View>
      )}

      {problem ? <Notice tone="review" title={problem} /> : null}
      {error ? <LoadError message={formatCampaignError(error)} /> : null}
      {libraryOpen ? (
        <MediaPickerSheet
          spec={spec}
          attachedIds={creatives.map((c) => c.media_asset_id)}
          pendingId={attach.isPending ? attach.variables : null}
          error={attach.error}
          onPick={pickFromLibrary}
          onClose={() => setLibraryOpen(false)}
        />
      ) : null}
    </Card>
  )
}

export function CreativePicker({
  campaignId,
  format,
  creatives,
  disabled = false,
  replace,
}: {
  campaignId: number
  format: CampaignFormat
  creatives: CampaignCreativeDto[]
  disabled?: boolean
  /** Offers Replace on each file instead of adding and removing. */
  replace?: ReplaceArtwork
}) {
  const ui = useUi()
  const remove = useDeleteCreative(campaignId)
  const specs = specsForFormat(format)
  const atLimit = creatives.length >= MAX_CREATIVES_PER_CAMPAIGN
  // Files that fit none of this campaign's panels, e.g. bike art left over after the format was
  // narrowed to taxi tops. They'd never play, so say so.
  const fitted = new Set(specs.flatMap((spec) => creativesForPanel(spec.format, creatives)))
  const stray = creatives.filter((creative) => !fitted.has(creative))

  return (
    <View style={{ gap: 12 }}>
      {disabled ? null : (
        <Text style={{ ...type.body, color: ui.muted }}>
          {specs.length > 1 ? "One for each panel. " : ""}
          {CREATIVE_FORMATS_LABEL}, up to {MAX_MB} MB, {MAX_CREATIVES_PER_CAMPAIGN} files in all.
        </Text>
      )}
      {specs.map((spec) => (
        <PanelSection
          key={spec.format}
          campaignId={campaignId}
          spec={spec}
          creatives={creatives}
          disabled={disabled}
          atLimit={atLimit}
          replace={replace}
        />
      ))}
      {stray.length > 0 ? (
        <Card style={{ gap: 12 }}>
          <View style={{ gap: 4 }}>
            <Pill tone="bad" label="Doesn't fit this campaign" />
            <Text style={{ ...type.meta, color: ui.muted }}>
              These files don&apos;t match the panel this campaign runs on and won&apos;t play. Remove them, or change
              where it plays.
            </Text>
          </View>
          {stray.map((creative) => (
            <Artwork
              key={creative.id}
              campaignId={campaignId}
              creative={creative}
              ratio={creative.width && creative.height ? creative.width / creative.height : 3}
              onRemove={disabled || remove.isPending ? undefined : () => remove.mutate(creative.id)}
              replace={replace}
            />
          ))}
          {remove.error ? <LoadError message={formatCampaignError(remove.error)} /> : null}
        </Card>
      ) : null}
    </View>
  )
}
