import { Segmented, Text, radii, type as typeScale, useUi } from "@workspace/mobile-ui"
import {
  PREVIEW_AUDIENCES,
  hasTemplateTokens,
  previewAudiences,
  previewFor,
  type PreviewAudience,
} from "@workspace/ops-contracts"
import { Image } from "expo-image"
import { useState } from "react"
import { View } from "react-native"

import { SectionLabel } from "@/components/app/section-label"

/**
 * The announcement as a recipient's phone shows it, with sample values in place of personal fields.
 * An advertiser / driver switch appears when the send reaches both.
 */
export function AnnouncementPreview({
  title,
  body,
  imageUri,
  imageAlt,
  targetApps,
  timestamp = "now",
}: {
  title: string
  body: string
  imageUri?: string | null
  /** What the picture shows. */
  imageAlt?: string | null
  targetApps: string[]
  timestamp?: string
}) {
  const ui = useUi()
  const audiences = previewAudiences(targetApps)
  const [picked, setPicked] = useState<PreviewAudience>("customer")
  const audience = audiences.includes(picked) ? picked : audiences[0]!
  const shownTitle = previewFor(audience, title)
  const shownBody = previewFor(audience, body)

  return (
    <View style={{ gap: 8 }}>
      <SectionLabel title="How it looks" />
      {audiences.length > 1 ? (
        <Segmented options={audiences.map((option) => ({ value: option, label: option === "customer" ? "Advertiser" : "Driver" }))} value={audience} onChange={setPicked} />
      ) : null}
      <View style={{ backgroundColor: ui.card, borderColor: ui.border, borderWidth: 1, borderRadius: radii.card, padding: 14, gap: 4 }}>
        <View style={{ flexDirection: "row", justifyContent: "space-between", gap: 12 }}>
          <Text style={{ ...typeScale.small, fontWeight: "600", color: ui.muted }}>{PREVIEW_AUDIENCES[audience].appName}</Text>
          <Text style={{ ...typeScale.small, color: ui.muted }}>{timestamp}</Text>
        </View>
        <Text style={{ ...typeScale.row, color: shownTitle ? ui.text : ui.faint }}>{shownTitle || "Title"}</Text>
        <Text numberOfLines={4} style={{ ...typeScale.body, fontSize: 14, color: shownBody ? ui.text : ui.faint }}>
          {shownBody || "Your message"}
        </Text>
        {imageUri ? <Image source={{ uri: imageUri }} accessibilityLabel={imageAlt ?? undefined} style={{ width: "100%", aspectRatio: 2, borderRadius: radii.compact, marginTop: 8 }} contentFit="cover" /> : null}
      </View>
      {hasTemplateTokens(title, body) ? (
        <Text style={{ ...typeScale.meta, color: ui.muted }}>
          {audience === "customer"
            ? "Shown with a sample name, Jordan at Acme Ads."
            : "Shown with a sample name, Jordan. Drivers have no organisation, so that part is left out."}
        </Text>
      ) : null}
    </View>
  )
}
