import { useEffect, useState } from "react"
import { Image, View, type StyleProp, type ViewStyle } from "react-native"
import { Icon, useUi } from "@workspace/mobile-ui"

import { useTokenGetter } from "@/lib/auth/use-token-getter"

/**
 * An advertiser's file, fetched through our API with their token, so no storage URL ever reaches
 * the app. Shown whole rather than cropped: a cropped banner hides the edges they need to check.
 */
export function MediaImage({
  uri,
  label,
  isVideo = false,
  style,
}: {
  uri: string
  label: string
  isVideo?: boolean
  style?: StyleProp<ViewStyle>
}) {
  const ui = useUi()
  const getToken = useTokenGetter()
  const [token, setToken] = useState<string | null | undefined>(undefined)
  useEffect(() => {
    let live = true
    // Offline, Clerk throws when it has no saved token. The image can't load then anyway.
    void getToken()
      .catch(() => null)
      .then((t) => live && setToken(t))
    return () => {
      live = false
    }
  }, [getToken])

  return (
    <View
      accessible
      accessibilityRole="image"
      accessibilityLabel={isVideo ? `${label}, video` : label}
      style={[{ backgroundColor: ui.fill, alignItems: "center", justifyContent: "center", overflow: "hidden" }, style]}
    >
      {isVideo ? (
        <Icon name="play-circle" size={28} color={ui.muted} />
      ) : token === undefined ? null : (
        <Image
          source={{ uri, headers: token ? { Authorization: `Bearer ${token}` } : undefined }}
          style={{ width: "100%", height: "100%" }}
          resizeMode="contain"
        />
      )}
    </View>
  )
}
