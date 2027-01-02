import { useAuth } from "@clerk/clerk-expo"
import { Button, Text, type as typeScale, videoPageHtml } from "@workspace/mobile-ui"
import { useEffect, useState } from "react"
import { View } from "react-native"
import { WebView } from "react-native-webview"

import { API_URL } from "@/lib/ops-client"

/** Plays an uploaded video behind the ops login. Sits on black. */
export function PrivateVideo({ uri, label }: { uri: string; label: string }) {
  const { getToken } = useAuth()
  const [attempt, setAttempt] = useState(0)
  const [html, setHtml] = useState<string | null>(null)
  const [failed, setFailed] = useState(false)
  useEffect(() => {
    let live = true
    setHtml(null)
    setFailed(false)
    // A fresh token: they last a minute, and the download starts right away.
    getToken({ skipCache: true })
      .then((token) => {
        if (!live) return
        if (token) setHtml(videoPageHtml({ uri, token }))
        else setFailed(true)
      })
      .catch(() => live && setFailed(true))
    return () => {
      live = false
    }
  }, [getToken, uri, attempt])

  if (failed) {
    return (
      <View style={{ flex: 1, alignItems: "center", justifyContent: "center", gap: 14, padding: 24 }}>
        <Text style={{ ...typeScale.body, color: "#FFFFFF", textAlign: "center" }}>The video didn&apos;t load. Check your connection and try again.</Text>
        <Button kind="secondary" label="Try again" onPress={() => setAttempt(attempt + 1)} />
      </View>
    )
  }
  if (!html) return <View style={{ flex: 1 }} />
  return (
    <WebView
      key={attempt}
      accessibilityLabel={label}
      originWhitelist={["*"]}
      source={{ html, baseUrl: API_URL }}
      style={{ flex: 1, backgroundColor: "#000000" }}
      allowsInlineMediaPlayback
      mediaPlaybackRequiresUserAction={false}
      setSupportMultipleWindows={false}
      onMessage={({ nativeEvent }) => nativeEvent.data === "failed" && setFailed(true)}
    />
  )
}
