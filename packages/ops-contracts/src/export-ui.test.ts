import { describe, expect, it } from "vitest"

import { cellText, isCsvBase64, isPdfBase64, isXlsxBase64 } from "./export-ui"
import { buildStyledXlsx } from "./xlsx"

describe("isPdfBase64", () => {
  it("accepts a real PDF header and refuses an HTML error page", () => {
    expect(isPdfBase64(Buffer.from("%PDF-1.7\n...").toString("base64"))).toBe(true)
    expect(isPdfBase64(Buffer.from("<html>502 Bad Gateway</html>").toString("base64"))).toBe(false)
    expect(isPdfBase64("")).toBe(false)
  })
})

describe("isCsvBase64", () => {
  it("accepts a CSV with the mark ours carry and refuses an HTML error page", () => {
    expect(isCsvBase64(Buffer.from("\uFEFFName\nWanjikũ").toString("base64"))).toBe(true)
    expect(isCsvBase64(Buffer.from("<html>502 Bad Gateway</html>").toString("base64"))).toBe(false)
  })
})

describe("isXlsxBase64", () => {
  it("accepts a workbook we made and refuses a PDF", async () => {
    const blob = await buildStyledXlsx("Drivers", ["Name"], [["Amina"], [""]])
    expect(isXlsxBase64(Buffer.from(await blob.arrayBuffer()).toString("base64"))).toBe(true)
    expect(isXlsxBase64(Buffer.from("%PDF-1.7").toString("base64"))).toBe(false)
    // Loading the Excel library takes over a second here, and much longer on a busy machine.
  }, 30_000)
})

describe("cellText", () => {
  it("turns missing values into empty cells, not the word null", () => {
    expect(cellText(null)).toBe("")
    expect(cellText(undefined)).toBe("")
    expect(cellText(0)).toBe("0")
    expect(cellText("Nairobi")).toBe("Nairobi")
  })
})
