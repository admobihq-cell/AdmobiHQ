import { useRef, useState } from "react"
import { Alert, Image, View } from "react-native"
import { Button, Card, Icon, Notice, Pill, Sheet, Text, radii, type, useUi, useBlockedReason } from "@workspace/mobile-ui"
import {
  CREATIVE_FORMATS_LABEL,
  specsForFormat,
  type CampaignCreativeDto,
  type CampaignDto,
  type CampaignFormat,
  type MediaAssetDto,
} from "@workspace/ops-contracts"
import {
  SECOND_PRESS_MS,
  canReplaceArtwork,
  customerArtworkState,
  newArtworkProblem,
  panelToReplace,
  replaceArtworkNotes,
  replaceClosed,
  videoLimitNote,
} from "@workspace/ops-contracts/campaign-change-format"

import { CreativePicker } from "@/components/campaigns/creative-picker"
import { ArtworkPreview } from "@/components/media/artwork-viewer"
import { MediaPickerSheet } from "@/components/media/media-picker-sheet"
import { uiTone } from "@/lib/campaign-view"
import { mediaFileUrl } from "@/lib/media-client"
import { MAX_MB, pickCreatives, type PickedFile } from "@/lib/pick-creative"
import { useArtworkChange } from "@/lib/use-campaign-changes"
import { useOrgPermissions } from "@/lib/use-org"

type ArtworkChange = ReturnType<typeof useArtworkChange>
type Picked = { file: PickedFile } | { asset: MediaAssetDto }

/** iOS drops what opens while a sheet is still closing. */
const gap = () => new Promise((resolve) => setTimeout(resolve, 350))

/**
 * The artwork of a campaign that can't be edited any more. With the `artwork_changes` flag on, an approved campaign's
 * files can be replaced: ops checks the new one and loads it, and until then the old one stays on.
 */
export function ApprovedArtwork({ campaign, replaceOn }: { campaign: CampaignDto; replaceOn: boolean }) {
  const ui = useUi()
  const { can } = useOrgPermissions()
  const canWrite = can("creatives:write")
  const blocked = useBlockedReason() !== null
  const change = useArtworkChange(campaign.id)
  const [replacing, setReplacing] = useState<CampaignCreativeDto | null>(null)

  // Why something closed by itself, or that it worked: the card it was about can be gone by then.
  const [note, setNote] = useState<string | null>(null)

  const replaceable = canReplaceArtwork(campaign)
  // It arrived after all, or a teammate sent one first.
  if (replacing && !replaceable && !change.busy) {
    setReplacing(null)
    if (!change.problem) setNote(replaceClosed(campaign))
  }
  // The same button stays, switched off, while a change is open.
  const offered = replaceOn && canWrite && (replaceable || customerArtworkState(campaign)?.open)

  return (
    <View style={{ gap: 12 }}>
      <ArtworkChangeCard campaign={campaign} canWrite={canWrite} change={change} onNote={setNote} />
      {note ? (
        <View accessibilityLiveRegion="polite">
          <Notice tone="neutral" icon="info" title={note} />
        </View>
      ) : null}
      {change.sending && !replacing ? (
        <Notice tone="neutral" icon="upload" title="Sending your new artwork" detail="Keep the app open until it finishes." />
      ) : null}
      {replacing ? null : <Problem change={change} />}
      {campaign.creatives.length === 0 ? (
        <Text style={{ ...type.body, color: ui.muted }}>No artwork uploaded.</Text>
      ) : (
        <CreativePicker
          campaignId={campaign.id}
          format={campaign.format as CampaignFormat}
          creatives={campaign.creatives}
          disabled
          replace={
            offered
              ? {
                  disabled: !replaceable || change.busy || blocked,
                  onReplace: (creative) => {
                    change.clear()
                    setNote(null)
                    setReplacing(creative)
                  },
                }
              : undefined
          }
        />
      )}
      {replacing ? (
        <ReplaceSheets key={replacing.id} campaign={campaign} old={replacing} change={change} onClose={() => setReplacing(null)} />
      ) : null}
    </View>
  )
}

function Problem({ change }: { change: ArtworkChange }) {
  if (!change.problem) return null
  return (
    <View style={{ gap: 8 }} accessibilityRole="alert" accessibilityLiveRegion="assertive">
      <Notice tone="review" title={change.problem} />
      {change.checkAgain ? <Button kind="secondary" size="medium" label="Check again" onPress={change.checkAgain} /> : null}
    </View>
  )
}

/** New artwork we closed when a campaign came back for changes, with the reason. Goes above its artwork. */
export function ClosedArtwork({ campaign }: { campaign: CampaignDto }) {
  return <ArtworkChangeCard campaign={campaign} />
}

/** Where the latest change stands: waiting, approved, loaded or rejected, in our team's words. */
function ArtworkChangeCard({
  campaign,
  canWrite = false,
  change,
  onNote,
}: {
  campaign: CampaignDto
  canWrite?: boolean
  /** Without it the card only tells. */
  change?: ArtworkChange
  onNote?: (note: string | null) => void
}) {
  const ui = useUi()
  const { can } = useOrgPermissions()
  const state = customerArtworkState(campaign)
  if (!state) return null
  const file = state.change.new_file

  function confirmWithdraw() {
    if (!state || !change) return
    const { id, new_name, old_name } = state.change
    Alert.alert(
      "Withdraw the new artwork?",
      `"${new_name}" won't go on the screens, and "${old_name}" stays on this campaign. The file stays in your Media Library.`,
      [
        { text: "Keep it", style: "cancel" },
        {
          text: "Withdraw",
          style: "destructive",
          onPress: () => {
            change.clear()
            onNote?.(null)
            // The id is the one they were asked about: if it's gone by now, the API says so.
            change.withdraw(id, () => onNote?.(`"${new_name}" is withdrawn.`))
          },
        },
      ],
    )
  }

  return (
    <Card style={{ gap: 12 }}>
      <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 12 }}>
        <Text style={type.row}>New artwork</Text>
        <Pill label={state.label} tone={uiTone(state.tone)} />
      </View>
      {file && can("media:read") ? (
        <ArtworkPreview
          uri={mediaFileUrl(file.media_asset_id)}
          label={state.change.new_name}
          isVideo={file.resource_type === "video"}
          style={{ width: "100%", height: 112, borderRadius: radii.tile }}
        />
      ) : null}
      <Text style={{ ...type.body, color: ui.muted }}>{state.detail}</Text>
      {state.reason ? <Text style={type.body}>{state.reason}</Text> : null}
      {change && state.open && canWrite ? (
        <Button
          sends
          kind="secondary"
          size="medium"
          label="Withdraw new artwork"
          disabled={change.busy}
          loading={change.withdrawing}
          onPress={confirmWithdraw}
        />
      ) : null}
    </Card>
  )
}

function ReplaceSheets({
  campaign,
  old,
  change,
  onClose,
}: {
  campaign: CampaignDto
  old: CampaignCreativeDto
  change: ArtworkChange
  onClose: () => void
}) {
  const ui = useUi()
  const { can } = useOrgPermissions()
  const [picked, setPicked] = useState<Picked | null>(null)
  const [problem, setProblem] = useState<string | null>(null)
  /** What is open instead of the main sheet: iOS shows one at a time. */
  const [source, setSource] = useState<"phone" | "library" | null>(null)
  const readyAt = useRef(0)

  const format = panelToReplace(campaign, old)
  const specs = specsForFormat(format)
  const limits = [
    specs.map((spec) => `${spec.label}, ${spec.aspectLabel}`).join(" or "),
    videoLimitNote(campaign, old),
    CREATIVE_FORMATS_LABEL,
    `Up to ${MAX_MB} MB`,
  ]

  /** The same checks the API makes, before spending their data on the upload. */
  function take(next: Picked) {
    const size =
      "file" in next
        ? { width: next.file.width ?? null, height: next.file.height ?? null, durationSeconds: next.file.durationSeconds ?? null }
        : {
            width: next.asset.width,
            height: next.asset.height,
            durationSeconds: next.asset.duration_seconds == null ? null : Number(next.asset.duration_seconds),
          }
    const refusal = newArtworkProblem(campaign, old, size)
    setProblem(refusal)
    if (!refusal) setPicked(next)
  }

  async function fromPhone() {
    change.clear()
    setProblem(null)
    setSource("phone")
    await gap()
    const result = await pickCreatives().catch(() => ({ files: [], problem: "We couldn't open that file. Try another one." }))
    await gap()
    setProblem(result.problem)
    if (result.files[0]) take({ file: result.files[0] })
    backToSheet()
  }

  // Send is where a second tap on the picker's button would land.
  function backToSheet() {
    readyAt.current = Date.now() + 350 + SECOND_PRESS_MS
    setSource(null)
  }

  const name = picked && ("file" in picked ? picked.file.name : picked.asset.name)
  const isVideo = picked && ("file" in picked ? picked.file.mimeType.startsWith("video/") : picked.asset.resource_type === "video")
  const previewStyle = { width: "100%", height: 132, borderRadius: radii.tile } as const

  if (source === "library") {
    return (
      <MediaPickerSheet
        spec={specs[0]!}
        attachedIds={campaign.creatives.map((c) => c.media_asset_id)}
        pendingId={null}
        error={null}
        onPick={(asset) => {
          take({ asset })
          backToSheet()
        }}
        onClose={backToSheet}
      />
    )
  }

  return (
    <Sheet
      visible={source === null}
      onClose={onClose}
      title="Replace artwork"
      footer={
        <>
          <Button
            sends
            label="Send for review"
            disabled={!picked || change.busy}
            loading={change.sending}
            onPress={() => {
              if (!picked || Date.now() < readyAt.current) return
              change.send({ creativeId: old.id, ...("file" in picked ? { file: picked.file } : { mediaAssetId: picked.asset.id }) }, onClose)
            }}
          />
          <Button kind="text" label={change.sending ? "Close" : "Cancel"} onPress={onClose} />
        </>
      }
    >
      {/* First, so it is in view without scrolling. */}
      {problem ? (
        <View accessibilityRole="alert">
          <Notice tone="review" title={problem} />
        </View>
      ) : null}
      <Problem change={change} />
      {replaceArtworkNotes(campaign, old.name).map((note) => (
        <Text key={note} style={type.body}>
          {note}
        </Text>
      ))}
      {picked && name ? (
        <View style={{ gap: 6 }}>
          {"asset" in picked ? (
            <ArtworkPreview uri={mediaFileUrl(picked.asset.id)} label={name} isVideo={isVideo ?? false} style={previewStyle} />
          ) : (
            <View style={{ ...previewStyle, backgroundColor: ui.fill, alignItems: "center", justifyContent: "center", overflow: "hidden" }}>
              {isVideo ? (
                <Icon name="play-circle" size={28} color={ui.muted} />
              ) : (
                <Image source={{ uri: picked.file.uri }} style={{ width: "100%", height: "100%" }} resizeMode="contain" accessibilityLabel={name} />
              )}
            </View>
          )}
          <Text style={{ ...type.meta, color: ui.muted }} numberOfLines={1}>
            {name}
          </Text>
        </View>
      ) : null}
      <Button kind="secondary" size="medium" icon="smartphone" label="Choose from this phone" disabled={change.busy} onPress={() => void fromPhone()} />
      {can("media:read") ? (
        <Button
          kind="secondary"
          size="medium"
          icon="image"
          label="Choose from Media Library"
          disabled={change.busy}
          onPress={() => {
            change.clear()
            setProblem(null)
            setSource("library")
          }}
        />
      ) : null}
      <Text style={{ ...type.meta, color: ui.muted }}>{limits.filter(Boolean).join(" · ")}</Text>
      {change.sending ? (
        <Text style={{ ...type.meta, color: ui.muted }} accessibilityLiveRegion="polite">
          Sending. Keep the app open until it finishes.
        </Text>
      ) : null}
    </Sheet>
  )
}
