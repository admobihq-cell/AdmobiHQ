import { describe, expect, it } from "vitest"

import { renderMediaKitSpecPdf } from "./media-kit-spec-pdf"

/** Catches a non-Latin-1 glyph in the copy, which the renderer throws on. */
describe("MediaKitSpecPdf", () => {
  it("renders to non-empty PDF bytes", async () => {
    const bytes = await renderMediaKitSpecPdf()
    expect(bytes).toBeInstanceOf(Uint8Array)
    expect(bytes.length).toBeGreaterThan(0)
  })
})
