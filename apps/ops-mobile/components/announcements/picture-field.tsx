import { useMutation, useQueryClient } from "@tanstack/react-query"
import { Button, Notice, Text, radii, type as typeScale, useUi } from "@workspace/mobile-ui"
import { OPS_PICTURE_ALT_MAX, messagePictureProblem, createInFlightGuard, pictureSaveProblem, withinPictureLimit, type OpsMediaAssetDto, type PickedPicture } from "@workspace/ops-contracts"
import { Image } from "expo-image"
import { useMemo, useState } from "react"
import { View } from "react-native"

import { MediaPickerSheet } from "@/components/media/media-picker-sheet"
import { MediaThumb } from "@/components/media/media-thumb"
import { Field, Label } from "@/components/ui"
import { formatOpsError } from "@/lib/format-error"
import { API_URL, useOpsClient } from "@/lib/ops-client"
import { OPS_MEDIA_KEY } from "@/lib/use-ops-media"

/** Messages show a picture twice as wide as it is tall. */
const ASPECT = 2

/** The picture of a message: chosen from the Media Manager, or added to it here. */
export function PictureField({ value, onChange, disabled }: { value: PickedPicture | null; onChange: (next: PickedPicture | null) => void; disabled?: boolean }) {
  const ui = useUi()
  const [choosing, setChoosing] = useState(false)
  return (
    <View>
      <Label>Picture (optional)</Label>
      <View style={{ gap: 8 }}>
        {value ? (
          <>
            <Image source={{ uri: value.url }} accessibilityLabel={value.alt ?? "The picture you chose"} contentFit="cover" style={{ width: "100%", aspectRatio: ASPECT, borderRadius: radii.card, backgroundColor: ui.fill }} />
            <Text style={{ ...typeScale.meta, color: ui.muted }}>{value.alt ?? "No description"}</Text>
          </>
        ) : null}
        <View style={{ flexDirection: "row", gap: 8 }}>
          <Button size="medium" kind="secondary" icon="image" label={value ? "Change" : "Choose a picture"} disabled={disabled} onPress={() => setChoosing(true)} />
          {value ? <Button size="medium" kind="text" label="Remove" disabled={disabled} onPress={() => onChange(null)} /> : null}
        </View>
        <Text style={{ ...typeScale.meta, color: ui.muted }}>Some phones and inboxes hide pictures, so say everything in the message too.</Text>
      </View>
      {choosing ? (
        <MessagePicturePicker
          onClose={() => setChoosing(false)}
          onPicked={(picture) => {
            onChange(picture)
            setChoosing(false)
          }}
        />
      ) : null}
    </View>
  )
}

/** Choosing makes the public copy the message shows. A file without a description gets one first. */
function MessagePicturePicker({ onPicked, onClose }: { onPicked: (picture: PickedPicture) => void; onClose: () => void }) {
  const client = useOpsClient()
  const queryClient = useQueryClient()
  const [describing, setDescribing] = useState<OpsMediaAssetDto | null>(null)
  const [alt, setAlt] = useState("")
  const guard = useMemo(() => createInFlightGuard(), [])
  const use = useMutation({
    // Offline it fails at once, instead of waiting in a sheet that can't be closed.
    networkMode: "always",
    mutationFn: (file: { id: number; alt?: string }) => withinPictureLimit(client.media.messagePicture(file.id, file.alt)),
    onSuccess: onPicked,
    onSettled: () => {
      guard.finish()
      void queryClient.invalidateQueries({ queryKey: OPS_MEDIA_KEY })
    },
  })
  const choose = (file: { id: number; alt?: string }) => {
    if (guard.tryStart()) use.mutate(file)
  }
  const problem = use.isError ? pictureSaveProblem(use.error, formatOpsError(use.error, API_URL)) : null

  return (
    <MediaPickerSheet
      title={describing ? "Describe the picture" : "Choose a picture"}
      pictures
      check={(asset) => {
        const message = messagePictureProblem(asset)
        return { level: message ? "fail" : "ok", message }
      }}
      pendingId={use.isPending ? use.variables.id : null}
      problem={problem}
      onPick={(asset) => {
        // A second tap must not clear the first one's progress.
        if (use.isPending) return
        if (asset.alt) return choose({ id: asset.id })
        use.reset()
        setAlt("")
        setDescribing(asset)
      }}
      onClose={onClose}
    >
      {describing ? (
        <View style={{ gap: 14 }}>
          <MediaThumb asset={describing} style={{ width: "100%", aspectRatio: ASPECT, borderRadius: radii.card }} />
          <DescriptionField value={alt} onChange={setAlt} editable={!use.isPending} />
          {problem ? <Notice title={problem} /> : null}
          <Button sends label="Use this picture" loading={use.isPending} disabled={!alt.trim() || use.isPending} onPress={() => choose({ id: describing.id, alt: alt.trim() })} />
          <Button kind="text" label="Back" disabled={use.isPending} onPress={() => setDescribing(null)} />
        </View>
      ) : undefined}
    </MediaPickerSheet>
  )
}

/** What a picture shows, for people who can't see it. */
export function DescriptionField({ value, onChange, editable = true }: { value: string; onChange: (value: string) => void; editable?: boolean }) {
  const ui = useUi()
  return (
    <View style={{ gap: 6 }}>
      <View>
        <Label>What it shows</Label>
        <Field value={value} onChangeText={onChange} placeholder="The Kenyan flag over Nairobi at sunrise" accessibilityLabel="What it shows" maxLength={OPS_PICTURE_ALT_MAX} multiline autoCapitalize="sentences" editable={editable} />
      </View>
      <Text style={{ ...typeScale.meta, color: ui.muted }}>For people who can&apos;t see it, and for inboxes that hide pictures.</Text>
    </View>
  )
}
