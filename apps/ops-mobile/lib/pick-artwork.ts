import * as ImagePicker from "expo-image-picker"
import { MAX_CREATIVE_BYTES } from "@workspace/ops-contracts"

const MAX_MB = Math.floor(MAX_CREATIVE_BYTES / 1024 / 1024)
const TYPES: Record<string, string> = { png: "image/png", gif: "image/gif", mp4: "video/mp4" }

export type PickedFile = { uri: string; name: string; type: string; size?: number }

/** Why a file is too big to send, or null. */
export const sizeProblem = (file: Pick<PickedFile, "name" | "size">) => (file.size && file.size > MAX_CREATIVE_BYTES ? `${file.name} is over ${MAX_MB}MB.` : null)

/** Files from the phone's photo library, as they are: editing would stop an animated GIF. Empty when they changed their mind. */
export async function pickArtwork({ multiple = false, pictures = false }: { multiple?: boolean; /** Leave videos out. */ pictures?: boolean } = {}): Promise<PickedFile[]> {
  // Asked first, because iOS otherwise asks only after a video has been chosen.
  const permission = await ImagePicker.requestMediaLibraryPermissionsAsync()
  if (!permission.granted) throw new Error("Allow photo access in your phone's settings to add files.")
  const result = await ImagePicker.launchImageLibraryAsync({
    mediaTypes: pictures ? ["images"] : ["images", "videos"],
    quality: 1,
    allowsEditing: false,
    allowsMultipleSelection: multiple,
    // An iPhone's own photos are HEIC, which we don't take: this hands them over as JPG.
    preferredAssetRepresentationMode: ImagePicker.UIImagePickerPreferredAssetRepresentationMode.Compatible,
  })
  return (result.assets ?? []).map((asset) => {
    const name = asset.fileName ?? asset.uri.split("/").pop() ?? "artwork"
    const extension = asset.uri.split(".").pop()?.toLowerCase() ?? ""
    return {
      uri: asset.uri,
      name,
      type: asset.mimeType ?? TYPES[extension] ?? (asset.type === "video" ? "video/mp4" : "image/jpeg"),
      size: asset.fileSize ?? undefined,
    }
  })
}
