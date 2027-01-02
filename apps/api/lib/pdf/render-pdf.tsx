import type { ReactElement } from "react"
import { render, type PdfMetadata } from "takumi-pdf"
import { PageNumber, TotalPages } from "takumi-pdf/primitives"
import { LOGO_MARK_BYTES } from "./logo-mark"
import { WORDMARK_BYTES, WORDMARK_SRC } from "./logo-typemark"

/** Approximate sRGB match for this project's --primary token
 * (oklch(0.48 0.14 43)) — PDF rendering needs a literal color, not a CSS
 * variable, so this is duplicated here rather than shared with the web
 * app's token file. Exported for document-shell.tsx and data-table.tsx
 * so every primitive stays on the same brand color. */
export const BRAND_COLOR = "#b45309"
export const BRAND_COLOR_LIGHT = "#fef3e2"

/** Referenced by DocumentShell as <img src={LOGO_SRC} /> — Takumi does
 * not fetch images itself, so the actual bytes are supplied below via
 * the `images` render option, keyed by this same string. */
export const LOGO_SRC = "admobi-logo-mark.png"

function DocumentFooter(): ReactElement {
  return (
    <div tw="flex justify-between w-full text-[9px] text-gray-400">
      <span>Admobi · admobihq.com — confidential, internal use only</span>
      <span>
        Page <PageNumber /> of <TotalPages />
      </span>
    </div>
  )
}

/** Renders a JSX element tree to PDF bytes via Takumi (no headless
 * browser). Mirrors lib/email/render-template.ts's shape — the one seam
 * that changes if Takumi turns out not to work (see Task 1's go/no-go).
 * Every document gets A4 sizing, the Admobi logo, and a repeating
 * page-number footer for free — callers only describe body content and,
 * optionally, their own document metadata. */
export async function renderPdf(
  element: ReactElement,
  /** `footer` replaces the internal "confidential" footer — customer-facing
   * documents (quotes, invoices) pass their own. */
  options: { metadata?: PdfMetadata; footer?: ReactElement; landscape?: boolean } = {},
): Promise<Uint8Array> {
  try {
    return await render(element, {
      size: "a4",
      landscape: options.landscape,
      footer: options.footer ?? <DocumentFooter />,
      images: [
        { src: LOGO_SRC, data: LOGO_MARK_BYTES },
        { src: WORDMARK_SRC, data: WORDMARK_BYTES },
      ],
      metadata: options.metadata,
    })
  } catch (error) {
    console.error("[PDF] Failed to render document:", error)
    throw error
  }
}
