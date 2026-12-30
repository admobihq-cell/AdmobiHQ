import type { ReactElement } from "react"

import type { CompanySeller } from "@workspace/ops-contracts"
import {
  ASPECT_TOLERANCE,
  CREATIVE_FORMATS_LABEL,
  CREATIVE_SPECS,
  MAX_CREATIVE_BYTES,
  MAX_CREATIVES_PER_CAMPAIGN,
} from "@workspace/ops-contracts"

import { renderPdf } from "@/lib/pdf/render-pdf"
import { latin1 } from "@/lib/pdf/latin1"
import { BrandHeader, BrandPage, CUSTOMER_PDF_FOOTER, HAIRLINE, LABEL, MUTED, TABLE_CELL, TABLE_HEAD_CELL } from "@/lib/pdf/primitives/brand"

/*
 * The creative spec sheet emailed to media kit requests. "What we enforce"
 * reads straight from creative-specs.ts, so it can't drift from the upload
 * validator. "What we recommend" is guidance, not something the app checks.
 * Plain ASCII only: the PDF font is Latin-1 and the renderer throws otherwise.
 */

const specs = Object.values(CREATIVE_SPECS)

const ENFORCED: string[] = [
  `File types: ${CREATIVE_FORMATS_LABEL} only. WebP, WebM and BMP are rejected - the player cannot decode them.`,
  `Up to ${MAX_CREATIVE_BYTES / (1024 * 1024)} MB per file, and up to ${MAX_CREATIVES_PER_CAMPAIGN} creatives per campaign.`,
  `Aspect ratio must match the panel within ${ASPECT_TOLERANCE * 100}%. Anything else is rejected at upload, because it would crop or letterbox on the screen.`,
  "Smaller than the recommended canvas is accepted, with a warning that it may look soft.",
  "A campaign running on both taxi tops and bike boxes needs at least one creative for each panel shape.",
]

const RECOMMENDED: { title: string; body: string }[] = [
  {
    title: "Colour",
    body: "Export in RGB (sRGB), 8 bits per channel. LED panels emit light, so CMYK files shift colour and some CMYK JPGs will not decode at all. Convert print artwork before you upload.",
  },
  {
    title: "Background",
    body: "Use a solid, full-bleed background. Do not rely on transparency in PNG or GIF - there is nothing behind the panel to show through.",
  },
  {
    title: "Video",
    body: "MP4 with H.264 video, constant frame rate (25 or 30 fps), no audio track (the panels are silent). 10 to 15 seconds that loop cleanly work best.",
  },
  {
    title: "Legibility",
    body: "Viewers see the panel from a moving car or the pavement for a few seconds. Keep it to one message and about seven words, large bold type, high contrast, logo clearly visible.",
  },
  {
    title: "Safe area",
    body: "Keep text and logos about 5% in from every edge. Avoid hairlines, small print and fine gradients, which break up on LED pixels.",
  },
  {
    title: "Brightness",
    body: "Large areas of pure white glare at night. Prefer a strong brand colour or dark background with light text.",
  },
  {
    title: "Per side",
    body: "Each panel plays the same creative on every side today. Design one artwork per panel shape.",
  },
]

const SECTION_GAP = { marginTop: 22 }

export function MediaKitSpecPdf({ company }: { company: CompanySeller }): ReactElement {
  return (
    <BrandPage>
      <BrandHeader company={company} title="Creative specs" subtitle="Media kit - artwork for Admobi screens" />

      <span style={LABEL}>Panels</span>
      <table style={{ width: "100%", borderCollapse: "collapse", marginTop: 10 }}>
        <thead>
          <tr>
            {["Panel", "Physical size", "Aspect ratio", "Recommended canvas", "Sides", "Pitch"].map((h) => (
              <th key={h} style={{ ...TABLE_HEAD_CELL, textAlign: "left" }}>
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {specs.map((spec) => (
            <tr key={spec.format}>
              <td style={{ ...TABLE_CELL, fontWeight: 700 }}>{spec.label}</td>
              <td style={TABLE_CELL}>{`${spec.widthMm} x ${spec.heightMm} mm`}</td>
              <td style={TABLE_CELL}>{spec.aspectLabel}</td>
              <td style={TABLE_CELL}>{`${spec.recommendedWidthPx} x ${spec.recommendedHeightPx} px`}</td>
              <td style={TABLE_CELL}>{spec.sidesLabel}</td>
              <td style={TABLE_CELL}>{spec.pitch ?? "-"}</td>
            </tr>
          ))}
        </tbody>
      </table>

      <div style={{ ...SECTION_GAP, display: "flex", flexDirection: "column" }}>
        <span style={LABEL}>What our upload checks enforce</span>
        <div style={{ display: "flex", flexDirection: "column", marginTop: 10, lineHeight: 1.55 }}>
          {ENFORCED.map((line) => (
            <span key={line} style={{ marginBottom: 6 }}>{`-  ${line}`}</span>
          ))}
        </div>
      </div>

      <div style={{ ...SECTION_GAP, display: "flex", flexDirection: "column" }}>
        <span style={LABEL}>What we recommend</span>
        <span style={{ color: MUTED, marginTop: 6 }}>
          Not checked at upload, but it is what makes creative look good on the street.
        </span>
        <div style={{ display: "flex", flexDirection: "column", marginTop: 10 }}>
          {RECOMMENDED.map((item) => (
            <div
              key={item.title}
              style={{ display: "flex", padding: "8px 0", borderBottom: `1px solid ${HAIRLINE}`, lineHeight: 1.5 }}
            >
              <span style={{ width: 90, flexShrink: 0, fontWeight: 700 }}>{item.title}</span>
              <span style={{ flex: 1 }}>{item.body}</span>
            </div>
          ))}
        </div>
      </div>

      <span style={{ ...SECTION_GAP, color: MUTED }}>
        {latin1(`Questions about artwork? Write to ${company.email} and our team will help.`)}
      </span>
    </BrandPage>
  )
}

/** The attachment bytes. Customer footer, not the internal "confidential" one. */
export function renderMediaKitSpecPdf(company: CompanySeller): Promise<Uint8Array> {
  return renderPdf(<MediaKitSpecPdf company={company} />, {
    footer: CUSTOMER_PDF_FOOTER,
    metadata: { title: "Admobi creative specs" },
  })
}
