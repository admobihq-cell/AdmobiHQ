import * as ImagePicker from "expo-image-picker"
import { MAX_CREATIVE_BYTES } from "@workspace/ops-contracts"

import type { PickedCreative } from "@/lib/campaigns-client"

export const MAX_MB = Math.floor(MAX_CREATIVE_BYTES / 1024 / 1024)

export type PickedFile = PickedCreative & { width?: number; height?: number; durationSeconds?: number }

/** expo-image-picker reports the asset's own mime type on most paths, but not
 * all — fall back to the extension so the server gets something it can match
 * against the allow-list rather than a rejected empty string. */
function mimeTypeFor(asset: ImagePicker.ImagePickerAsset): string {
  if (asset.mimeType) return asset.mimeType
  const extension = asset.uri.split(".").pop()?.toLowerCase()
  if (extension === "png") return "image/png"
  if (extension === "gif") return "image/gif"
  if (extension === "mp4") return "video/mp4"
  if (asset.type === "video") return "video/mp4"
  return "image/jpeg"
}

/** Opens the phone's photo library. `problem` names what was left out, or why nothing opened. */
export async function pickCreatives({ multiple = false } = {}): Promise<{ files: PickedFile[]; problem: string | null }> {
  // SDK 54 keeps videoExportPreset at "Passthrough", which means iOS asks
  // for media-library permission the moment a video is selected. Asking
  // first turns a surprise post-selection dialog into an expected one.
  const permission = await ImagePicker.requestMediaLibraryPermissionsAsync()
  if (!permission.granted) {
    return { files: [], problem: "Allow photo access in your phone's settings to add files." }
  }
  const result = await ImagePicker.launchImageLibraryAsync({
    mediaTypes: ["images", "videos"],
    // quality 1 + no editing is what keeps an animated GIF animated on
    // Android; anything else hands back the first frame as a PNG.
    quality: 1,
    allowsEditing: false,
    allowsMultipleSelection: multiple,
  })
  if (result.canceled) return { files: [], problem: null }

  const files: PickedFile[] = []
  let problem: string | null = null
  for (const asset of result.assets) {
    const name = asset.fileName ?? asset.uri.split("/").pop() ?? "creative"
    if (asset.fileSize && asset.fileSize > MAX_CREATIVE_BYTES) {
      problem = `${name} is over ${MAX_MB}MB.`
      continue
    }
    files.push({
      uri: asset.uri,
      name,
      mimeType: mimeTypeFor(asset),
      sizeBytes: asset.fileSize ?? undefined,
      width: asset.width || undefined,
      height: asset.height || undefined,
      durationSeconds: asset.duration ? asset.duration / 1000 : undefined,
    })
  }
  return { files, problem }
}
