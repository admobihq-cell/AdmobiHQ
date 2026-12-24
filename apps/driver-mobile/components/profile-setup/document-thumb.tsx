import { ActivityIndicator, Image, View } from "react-native"
import { Icon, radii, useUi } from "@workspace/mobile-ui"

import { useDocumentPreview } from "@/lib/driver-documents"

/** A small picture of an uploaded document, or a plain tile until there is one. */
export function DocumentThumb({ id, busy = false, size = 56 }: { id: number | undefined; busy?: boolean; size?: number }) {
  const ui = useUi()
  const preview = useDocumentPreview(id)
  return (
    <View
      style={{
        width: size,
        height: size,
        borderRadius: radii.tile,
        overflow: "hidden",
        backgroundColor: ui.fill,
        alignItems: "center",
        justifyContent: "center",
      }}
    >
      {busy || (id !== undefined && preview.isPending) ? (
        <ActivityIndicator color={ui.muted} />
      ) : preview.data ? (
        <Image source={{ uri: preview.data }} style={{ width: size, height: size }} accessibilityIgnoresInvertColors />
      ) : (
        <Icon name={id === undefined ? "camera" : "file-text"} color={ui.muted} />
      )}
    </View>
  )
}
