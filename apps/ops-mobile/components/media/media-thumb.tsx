import { Icon, useUi } from "@workspace/mobile-ui"
import type { OpsMediaAssetDto } from "@workspace/ops-contracts"
import { View, type ViewStyle } from "react-native"

import { PrivateImage } from "@/components/app/private-image"
import { useOpsClient } from "@/lib/ops-client"

/** A file of the Media Manager, shown whole: a cropped banner hides the edges people need to check. */
export function MediaThumb({ asset, style }: { asset: OpsMediaAssetDto; style: ViewStyle }) {
  const ui = useUi()
  const client = useOpsClient()
  const isVideo = asset.resource_type === "video"
  const label = asset.alt ?? asset.name
  return (
    <View
      accessible
      accessibilityRole="image"
      accessibilityLabel={isVideo ? `${label}, video` : label}
      style={[{ backgroundColor: ui.fill, alignItems: "center", justifyContent: "center", overflow: "hidden" }, style]}
    >
      {isVideo ? (
        <Icon name="play-circle" size={28} color={ui.muted} />
      ) : (
        <PrivateImage uri={client.media.fileUrl(asset.id)} label={label} style={{ width: "100%", height: "100%" }} contentFit="contain" />
      )}
    </View>
  )
}
