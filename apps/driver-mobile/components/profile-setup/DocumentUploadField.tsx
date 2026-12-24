import { useAuth } from "@clerk/expo"
import * as ImagePicker from "expo-image-picker"
import { useState } from "react"
import { View } from "react-native"
import { Button, Card, Pill, Text, type as textType, useUi } from "@workspace/mobile-ui"
import type { DriverDocumentDto, DriverDocumentType } from "@workspace/ops-contracts"

import { DocumentThumb } from "@/components/profile-setup/document-thumb"
import { uploadDriverDocument } from "@/lib/driver-profile"

export function DocumentUploadField({
  type,
  label,
  hint,
  optional = false,
  document,
  onUploaded,
}: {
  type: DriverDocumentType
  label: string
  hint: string
  optional?: boolean
  document: DriverDocumentDto | undefined
  onUploaded: (doc: DriverDocumentDto) => void
}) {
  const ui = useUi()
  const { getToken } = useAuth()
  const [uploading, setUploading] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function pick(from: "camera" | "library") {
    setError(null)
    const permission =
      from === "camera"
        ? await ImagePicker.requestCameraPermissionsAsync()
        : await ImagePicker.requestMediaLibraryPermissionsAsync()
    if (!permission.granted) {
      setError(`Allow ${from === "camera" ? "camera" : "photo"} access in your phone's settings, then try again.`)
      return
    }
    const result =
      from === "camera"
        ? await ImagePicker.launchCameraAsync({ quality: 0.8 })
        : await ImagePicker.launchImageLibraryAsync({ mediaTypes: ["images"], quality: 0.8 })
    const asset = result.canceled ? null : result.assets[0]
    if (!asset) return
    setUploading(true)
    try {
      onUploaded(
        await uploadDriverDocument(getToken, type, {
          uri: asset.uri,
          name: asset.fileName ?? "photo.jpg",
          type: asset.mimeType ?? "image/jpeg",
        }),
      )
    } catch (err) {
      setError(err instanceof Error ? err.message : "That didn't upload. Try again.")
    } finally {
      setUploading(false)
    }
  }

  return (
    <Card>
      <View style={{ flexDirection: "row", alignItems: "center", gap: 12 }}>
        <DocumentThumb id={document?.id} busy={uploading} />
        <View style={{ flex: 1, gap: 2 }}>
          <Text style={textType.row}>{label}</Text>
          <Text style={{ ...textType.meta, color: ui.muted }}>{hint}</Text>
        </View>
        {document ? <Pill tone="good" label="Added" /> : optional ? <Pill label="Optional" /> : null}
      </View>
      <View style={{ flexDirection: "row", gap: 8 }}>
        <Button
          kind="secondary"
          size="medium"
          icon="camera"
          label={document ? "Retake" : "Take photo"}
          accessibilityHint={label}
          disabled={uploading}
          onPress={() => void pick("camera")}
          style={{ flex: 1 }}
        />
        <Button
          kind="secondary"
          size="medium"
          icon="image"
          label="Choose"
          accessibilityHint={label}
          disabled={uploading}
          onPress={() => void pick("library")}
          style={{ flex: 1 }}
        />
      </View>
      {error ? (
        <Text style={{ ...textType.meta, color: ui.onBadSoft }} accessibilityLiveRegion="polite">
          {error}
        </Text>
      ) : null}
    </Card>
  )
}
