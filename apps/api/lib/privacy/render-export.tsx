import { NextResponse } from "next/server"

import { exportFileName } from "@workspace/ops-contracts"

import { jsonError } from "@/lib/api-utils"
import { loadCompany } from "@/lib/billing/company"
import { CUSTOMER_PDF_FOOTER } from "@/lib/pdf/primitives/brand"
import { renderPdf } from "@/lib/pdf/render-pdf"
import {
  PersonalDataExportPdf,
  type ExportField,
  type ExportSection,
} from "@/lib/pdf/templates/personal-data-export-pdf"

/** Renders the export and wraps it in a no-store PDF download response. */
export async function personalDataExportResponse(
  preparedFor: ExportField[],
  sections: ExportSection[],
  logTag: string,
): Promise<NextResponse> {
  const generatedAt = new Date().toLocaleString("en-KE", {
    year: "numeric",
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    timeZone: "Africa/Nairobi",
  })

  try {
    const bytes = await renderPdf(
      <PersonalDataExportPdf
        company={await loadCompany()}
        subtitle={`Personal data export · ${generatedAt}`}
        preparedFor={preparedFor}
        sections={sections}
        footnote="This is a copy of the personal data Admobi holds about you, prepared at your request under section 26 of the Kenya Data Protection Act, 2019. It contains personal information — store it somewhere safe."
      />,
      {
        footer: CUSTOMER_PDF_FOOTER,
        metadata: {
          title: "Admobi — Your data",
          authors: ["Admobi"],
          creationDate: new Date().toISOString().slice(0, 10),
        },
      },
    )
    return new NextResponse(Buffer.from(bytes), {
      status: 200,
      headers: {
        "Content-Type": "application/pdf",
        "Content-Disposition": `attachment; filename="${exportFileName("admobi data export", null, "pdf")}"`,
        // Personal data: never let a shared cache or the browser cache keep it.
        "Cache-Control": "private, no-store",
      },
    })
  } catch (error: unknown) {
    console.error(`[${logTag}]`, error)
    return jsonError("PDF generation failed", 500)
  }
}
