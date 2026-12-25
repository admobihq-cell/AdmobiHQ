import { useState } from "react"

import { buildPdfHtml } from "@/components/billing/pdf-html"

/** Expo web has no react-native-webview, so the same page goes in an iframe. */
export function PdfView({ base64 }: { base64: string }) {
  const [html] = useState(() => buildPdfHtml(base64))
  return <iframe title="Document preview" srcDoc={html} style={{ flex: 1, border: "none" }} />
}
