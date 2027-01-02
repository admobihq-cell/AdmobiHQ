import { useEffect, useState } from "react"
import { ActivityIndicator, Image, Modal, Pressable, View, type StyleProp, type ViewStyle } from "react-native"
import { useSafeAreaInsets } from "react-native-safe-area-context"
import { WebView } from "react-native-webview"
import { Button, IconButton, Text, type, videoPageHtml } from "@workspace/mobile-ui"

import { MediaImage } from "@/components/media/media-image"
import { useTokenGetter } from "@/lib/auth/use-token-getter"
import { API_URL } from "@/lib/campaigns-client"

export type Artwork = { uri: string; label: string; isVideo: boolean }

/** The file itself, fetched with a fresh token: they last a minute, and the download starts right away. */
function ArtworkContent({ artwork: { uri, label, isVideo }, onClose }: { artwork: Artwork; onClose: () => void }) {
  const getToken = useTokenGetter()
  const [attempt, setAttempt] = useState(0)
  const [token, setToken] = useState<string | null>(null)
  const [state, setState] = useState<"loading" | "ready" | "failed">("loading")
  useEffect(() => {
    let live = true
    getToken({ skipCache: true })
      .then((fresh) => {
        if (!live) return
        if (fresh) setToken(fresh)
        else setState("failed")
      })
      .catch(() => live && setState("failed"))
    return () => {
      live = false
    }
  }, [getToken, attempt])

  if (state === "failed") {
    return (
      <View style={{ flex: 1, alignItems: "center", justifyContent: "center", gap: 14, padding: 24 }} accessibilityRole="alert">
        <Text style={{ ...type.body, color: "#FFFFFF", textAlign: "center" }}>
          The {isVideo ? "video" : "image"} didn&apos;t load. Check your connection and try again.
        </Text>
        <Button
          kind="secondary"
          label="Try again"
          onPress={() => {
            setToken(null)
            setState("loading")
            setAttempt(attempt + 1)
          }}
        />
      </View>
    )
  }
  if (isVideo && token) {
    return (
      <WebView
        accessibilityLabel={label}
        originWhitelist={["*"]}
        source={{ html: videoPageHtml({ uri, token }), baseUrl: API_URL }}
        style={{ flex: 1, backgroundColor: "#000000" }}
        allowsInlineMediaPlayback
        mediaPlaybackRequiresUserAction={false}
        setSupportMultipleWindows={false}
        onMessage={({ nativeEvent }) => nativeEvent.data === "failed" && setState("failed")}
      />
    )
  }
  return (
    <Pressable style={{ flex: 1 }} onPress={onClose} accessibilityRole="button" accessibilityLabel={`${label}. Close`}>
      {token ? (
        <Image
          source={{ uri, headers: { Authorization: `Bearer ${token}` } }}
          style={{ flex: 1 }}
          resizeMode="contain"
          onLoad={() => setState("ready")}
          onError={() => setState("failed")}
        />
      ) : null}
      {state === "loading" ? (
        <ActivityIndicator color="#FFFFFF" accessibilityLabel="Loading" style={{ position: "absolute", top: 0, right: 0, bottom: 0, left: 0 }} />
      ) : null}
    </Pressable>
  )
}

/** One image or video on its own, full screen. Render it inside an open sheet to show it over that sheet. */
export function ArtworkViewer({ artwork, onClose }: { artwork: Artwork | null; onClose: () => void }) {
  const insets = useSafeAreaInsets()
  return (
    <Modal visible={artwork !== null} transparent animationType="fade" onRequestClose={onClose} statusBarTranslucent>
      {/* Clear of the close button, and of the player's own buttons at the bottom. */}
      <View
        style={{ flex: 1, backgroundColor: "#000000", paddingTop: insets.top + 68, paddingBottom: insets.bottom + 12 }}
        accessibilityViewIsModal
      >
        {artwork ? <ArtworkContent key={artwork.uri} artwork={artwork} onClose={onClose} /> : null}
        <View style={{ position: "absolute", top: insets.top + 12, right: 20 }}>
          <IconButton icon="x" label="Close" size={44} onPress={onClose} />
        </View>
      </View>
    </Modal>
  )
}

/** A thumbnail that opens full screen, or plays. */
export function ArtworkPreview({ uri, label, isVideo, style }: Artwork & { style?: StyleProp<ViewStyle> }) {
  const [open, setOpen] = useState(false)
  return (
    <>
      <Pressable
        onPress={() => setOpen(true)}
        accessibilityRole="button"
        accessibilityLabel={isVideo ? `Play ${label}` : `See ${label} full screen`}
        style={({ pressed }) => ({ opacity: pressed ? 0.85 : 1 })}
      >
        <MediaImage uri={uri} label={label} isVideo={isVideo} style={style} />
      </Pressable>
      <ArtworkViewer artwork={open ? { uri, label, isVideo } : null} onClose={() => setOpen(false)} />
    </>
  )
}
