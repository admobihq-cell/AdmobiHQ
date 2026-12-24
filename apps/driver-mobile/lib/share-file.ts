import { File, Paths } from "expo-file-system"
import * as Print from "expo-print"
import * as Sharing from "expo-sharing"

import type { GetToken } from "@/lib/auth/use-token-getter"
import { EXPO_PUBLIC_API_URL } from "@/lib/env"

const API_URL = EXPO_PUBLIC_API_URL ?? "http://localhost:3003"

/** Phones have no shared Downloads folder an app can write to, so a file leaves through the share sheet. */
async function share(file: { uri: string }, mimeType: string, UTI: string) {
  if (await Sharing.isAvailableAsync()) await Sharing.shareAsync(file.uri, { mimeType, UTI })
}

/**
 * Downloads a PDF with the driver's own session. The first bytes are checked because the helper
 * writes whatever the server sent: a refusal would otherwise be saved as a "PDF" holding an error.
 */
export async function downloadFile(getToken: GetToken, path: string, filename: string) {
  const token = await getToken()
  const target = new File(Paths.cache, filename)
  if (target.exists) target.delete()
  const file = await File.downloadFileAsync(`${API_URL}${path}`, target, {
    headers: token ? { Authorization: `Bearer ${token}` } : {},
    idempotent: true,
  })
  if (String.fromCharCode(...(await file.bytes()).subarray(0, 4)) !== "%PDF") {
    file.delete()
    throw new Error("That document isn't ready yet. Try again in a moment.")
  }
  await share(file, "application/pdf", "com.adobe.pdf")
}

export async function shareCsv(csv: string, filename: string) {
  const file = new File(Paths.cache, filename)
  if (file.exists) file.delete()
  file.create()
  file.write(csv)
  await share(file, "text/csv", "public.comma-separated-values-text")
}

/** Prints a page to a PDF, named for whoever receives it rather than the random name it is made with. */
export async function sharePdf(html: string, filename: string) {
  const { uri } = await Print.printToFileAsync({
    html,
    // A4: the default is US Letter. iOS takes its margins from here and Android from the page's own CSS.
    width: 595,
    height: 842,
    margins: { top: 51, bottom: 51, left: 45, right: 45 },
  })
  const target = new File(Paths.cache, filename)
  if (target.exists) target.delete()
  new File(uri).move(target)
  await share(target, "application/pdf", "com.adobe.pdf")
}
