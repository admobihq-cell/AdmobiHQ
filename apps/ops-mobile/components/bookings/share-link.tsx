import { Button } from "@workspace/mobile-ui"
import * as Clipboard from "expo-clipboard"
import { useState } from "react"
import { Share, View } from "react-native"

/** WhatsApp, SMS or anything else on the phone, with the words already written. */
export async function shareBookingLink(campaign: string, url: string) {
  // Closing the share sheet isn't a failure, and a phone that can't share still has Copy.
  await Share.share({ message: `Your Admobi booking for ${campaign}. Pay and add your artwork here: ${url}` }).catch(() => undefined)
}

export function ShareLink({ campaign, url }: { campaign: string; url: string }) {
  const [copied, setCopied] = useState(false)
  return (
    <View style={{ flexDirection: "row", gap: 8 }}>
      <Button size="medium" icon="share-2" label="Share link" onPress={() => void shareBookingLink(campaign, url)} style={{ flex: 1 }} />
      <Button size="medium" kind="secondary" icon={copied ? "check" : "copy"} label={copied ? "Copied" : "Copy link"} onPress={() => void Clipboard.setStringAsync(url).then(() => setCopied(true))} style={{ flex: 1 }} />
    </View>
  )
}
