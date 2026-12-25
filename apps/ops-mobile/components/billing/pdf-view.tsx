import { useState } from "react"
import { WebView } from "react-native-webview"

import { buildPdfHtml } from "@/components/billing/pdf-html"

/** A PDF on screen, from its base64. Give it a new `key` to show another. */
export function PdfView({ base64 }: { base64: string }) {
  const [html] = useState(() => buildPdfHtml(base64))
  return <WebView originWhitelist={["*"]} source={{ html, baseUrl: "https://unpkg.com/" }} style={{ flex: 1 }} setSupportMultipleWindows={false} />
}
