import * as ImagePicker from "expo-image-picker"
import { MAX_CREATIVE_BYTES } from "@workspace/ops-contracts"

const MAX_MB = Math.floor(MAX_CREATIVE_BYTES / 1024 / 1024)
const TYPES: Record<string, string> = { png: "image/png", gif: "image/gif", mp4: "video/mp4" }

/** One file from the phone's photo library, as it is: editing would stop an animated GIF. Null when they changed their mind. */
export async function pickArtwork(): Promise<{ uri: string; name: string; type: string; size?: number } | null> {
  // Asked first, because iOS otherwise asks only after a video has been chosen.
  const permission = await ImagePicker.requestMediaLibraryPermissionsAsync()
  if (!permission.granted) throw new Error("Allow photo access in your phone's settings to add artwork.")
  const result = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ["images", "videos"], quality: 1, allowsEditing: false })
  const asset = result.canceled ? null : result.assets[0]
  if (!asset) return null
  if (asset.fileSize && asset.fileSize > MAX_CREATIVE_BYTES) throw new Error(`That file is over ${MAX_MB}MB.`)
  const extension = asset.uri.split(".").pop()?.toLowerCase() ?? ""
  return {
    uri: asset.uri,
    name: asset.fileName ?? asset.uri.split("/").pop() ?? "artwork",
    type: asset.mimeType ?? TYPES[extension] ?? (asset.type === "video" ? "video/mp4" : "image/jpeg"),
    size: asset.fileSize ?? undefined,
  }
}
