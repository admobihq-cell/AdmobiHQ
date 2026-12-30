import { describe, expect, it, vi } from "vitest"

vi.mock("@/lib/prisma", () => ({ prisma: {} }))

import { processingSection } from "@/lib/privacy/data-export"

import { renderPdf } from "../render-pdf"
import { ADMOBI_COMPANY } from "@/lib/billing/company"
import { PersonalDataExportPdf } from "./personal-data-export-pdf"

describe("PersonalDataExportPdf", () => {
  it("renders every block kind, including user text with emoji and other scripts", async () => {
    const bytes = await renderPdf(
      <PersonalDataExportPdf
        company={ADMOBI_COMPANY}
        subtitle="Personal data export · 17 Dec 2026"
        preparedFor={[{ label: "Name", value: "Wanjiru 🚀 Kamau" }, { label: "Email", value: "" }]}
        sections={[
          { title: "Campaigns", blocks: [{ kind: "table", headers: ["Campaign", "Status"], rows: [["Launch 🎉 — Nairobi", "Approved"]] }] },
          { title: "Empty", blocks: [{ kind: "table", headers: ["A"], rows: [], empty: "Nothing here." }] },
          { title: "Note", intro: "Intro → text", blocks: [{ kind: "text", text: "日本語 text" }] },
          // The real processing notice: arrows and long copy, the widest layout we print.
          processingSection("driver"),
        ]}
        footnote="Keep it safe."
      />,
    )
    expect(bytes.length).toBeGreaterThan(0)
  })
})
