import { Button, Text, radii, type as typeScale, useUi } from "@workspace/mobile-ui"
import * as ImagePicker from "expo-image-picker"
import { useState } from "react"
import { Image, View } from "react-native"

import { Label } from "@/components/ui"
import { ANNOUNCEMENT_IMAGE_ASPECT, isAnnouncementImageCropAvailable, prepareAnnouncementImage, type AnnouncementImage } from "@/lib/announcement-image"

/** An optional picture, cut to the wide shape notifications show. */
export function ImageField({ value, onChange, onBusyChange, disabled }: { value: AnnouncementImage | null; onChange: (next: AnnouncementImage | null) => void; onBusyChange: (busy: boolean) => void; disabled?: boolean }) {
  const ui = useUi()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function pick() {
    setError(null)
    const permission = await ImagePicker.requestMediaLibraryPermissionsAsync()
    if (!permission.granted) return setError("Allow access to your photos in Settings to add an image.")
    // An older build has no cropper of its own, so the phone's editor does it.
    const canCrop = isAnnouncementImageCropAvailable()
    const result = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ["images"], quality: canCrop ? 1 : 0.85, allowsEditing: !canCrop, aspect: canCrop ? undefined : [2, 1] })
    const asset = result.canceled ? null : result.assets[0]
    if (!asset) return
    setBusy(true)
    onBusyChange(true)
    try {
      onChange(await prepareAnnouncementImage(asset))
    } catch {
      setError("We couldn't use that image. Try another one.")
    } finally {
      setBusy(false)
      onBusyChange(false)
    }
  }

  return (
    <View>
      <Label>Image (optional)</Label>
      <View style={{ gap: 8 }}>
        {value ? <Image source={{ uri: value.uri }} accessibilityLabel="The image you added" style={{ width: "100%", aspectRatio: ANNOUNCEMENT_IMAGE_ASPECT, borderRadius: radii.card, backgroundColor: ui.fill }} /> : null}
        <View style={{ flexDirection: "row", gap: 8 }}>
          <Button size="medium" kind="secondary" icon="image" label={value ? "Change" : "Add an image"} loading={busy} disabled={disabled} onPress={() => void pick()} />
          {value ? <Button size="medium" kind="text" label="Remove" disabled={busy || disabled} onPress={() => onChange(null)} /> : null}
        </View>
        <Text style={{ ...typeScale.meta, color: error ? ui.bad : ui.muted }}>{error ?? "Cut to twice as wide as it is tall."}</Text>
      </View>
    </View>
  )
}
