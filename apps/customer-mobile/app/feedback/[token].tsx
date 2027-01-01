import { useLocalSearchParams, useRouter } from "expo-router"
import * as WebBrowser from "expo-web-browser"
import { useCallback, useEffect, useRef, useState } from "react"
import { Card, EmptyState, Screen } from "@workspace/mobile-ui"

import { EXPO_PUBLIC_APP_URL } from "@/lib/env"

const APP_URL = EXPO_PUBLIC_APP_URL?.replace(/\/$/, "") || "https://app.admobihq.com"

/** The feedback message in the inbox leads here. The form is a web page, so it opens on top and this goes back after. */
export default function FeedbackScreen() {
  const router = useRouter()
  const { token } = useLocalSearchParams<{ token: string }>()
  const opened = useRef(false)
  const [failed, setFailed] = useState(false)

  const openForm = useCallback(async () => {
    setFailed(false)
    try {
      const { type } = await WebBrowser.openBrowserAsync(`${APP_URL}/feedback/${encodeURIComponent(token)}`)
      // Android answers as soon as the page is open. This screen waits underneath.
      if (type === WebBrowser.WebBrowserResultType.OPENED) return
      if (router.canGoBack()) router.back()
      else router.replace("/")
    } catch {
      setFailed(true)
    }
  }, [token, router])

  useEffect(() => {
    if (opened.current) return
    opened.current = true
    void openForm()
  }, [openForm])

  return (
    <Screen>
      <Card>
        <EmptyState
          icon="star"
          title={failed ? "The feedback form didn't open" : "Tell us how it went"}
          detail={failed ? "Check your connection, then try again." : "The form opens in your browser."}
          action={{ label: failed ? "Try again" : "Open the form", onPress: () => void openForm() }}
        />
      </Card>
    </Screen>
  )
}
