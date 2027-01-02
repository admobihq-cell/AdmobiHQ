import { IconButton } from "@workspace/mobile-ui"
import { useAuth } from "@clerk/clerk-expo"
import { Image } from "expo-image"
import { useCallback, useEffect, useState } from "react"
import { Modal, Pressable, View, type ImageStyle, type StyleProp } from "react-native"
import { useSafeAreaInsets } from "react-native-safe-area-context"

import { PrivateVideo } from "@/components/media/private-video"

/**
 * An uploaded file behind the ops login, fetched with the same bearer token the API calls use.
 * Tokens last a minute, so one that has gone stale by the time the picture loads is swapped once.
 */
export function PrivateImage({
  uri,
  label,
  style,
  contentFit = "cover",
}: {
  uri: string
  label: string
  style: StyleProp<ImageStyle>
  contentFit?: "cover" | "contain"
}) {
  const { getToken } = useAuth()
  const [auth, setAuth] = useState<{ token: string; retried: boolean } | null>(null)
  const load = useCallback(
    (retried: boolean) => void getToken({ skipCache: retried }).then((token) => token && setAuth({ token, retried })).catch(() => {}),
    [getToken],
  )
  useEffect(() => load(false), [load, uri])

  return (
    <Image
      source={auth ? { uri, headers: { Authorization: `Bearer ${auth.token}` } } : null}
      style={style}
      contentFit={contentFit}
      transition={150}
      accessibilityLabel={label}
      onError={() => {
        if (auth && !auth.retried) load(true)
      }}
    />
  )
}

export type OpenPhoto = { uri: string; label: string; video?: boolean }

/** One picture or video on its own, full size. */
export function PhotoViewer({ photo, onClose }: { photo: OpenPhoto | null; onClose: () => void }) {
  const insets = useSafeAreaInsets()
  return (
    <Modal visible={photo !== null} transparent animationType="fade" onRequestClose={onClose} statusBarTranslucent>
      <View style={{ flex: 1, backgroundColor: "rgba(0,0,0,0.92)" }} accessibilityViewIsModal>
        {photo?.video ? (
          // Clear of the close button, and of the player's own buttons at the bottom.
          <View style={{ flex: 1, paddingTop: insets.top + 68, paddingBottom: insets.bottom + 12 }}>
            <PrivateVideo uri={photo.uri} label={photo.label} />
          </View>
        ) : (
          <Pressable style={{ flex: 1 }} onPress={onClose} accessibilityLabel="Close picture">
            {photo ? <PrivateImage uri={photo.uri} label={photo.label} style={{ flex: 1 }} contentFit="contain" /> : null}
          </Pressable>
        )}
        <View style={{ position: "absolute", top: insets.top + 12, right: 20 }}>
          <IconButton icon="x" label="Close" size={44} onPress={onClose} />
        </View>
      </View>
    </Modal>
  )
}
