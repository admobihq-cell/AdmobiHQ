import { NextResponse } from "next/server"

import { exportFileName } from "@workspace/ops-contracts"

import { jsonError } from "@/lib/api-utils"
import { campaignReportPdf } from "@/lib/reports/campaign-report"
import { openSharedReport, PUBLIC_REPORT_HEADERS } from "@/lib/reports/share-links"

type Params = { params: Promise<{ token: string }> }

/** The shared report as a PDF, without money. */
export async function GET(req: Request, { params }: Params) {
  const opened = await openSharedReport(req, (await params).token, { pdf: true })
  if (opened.error) return opened.error
  const { data } = opened
  try {
    return new NextResponse(Buffer.from(await campaignReportPdf(data)), {
      headers: {
        ...PUBLIC_REPORT_HEADERS,
        "Content-Type": "application/pdf",
        "Content-Disposition": `attachment; filename="${exportFileName("campaign report", data.report.campaign.name, "pdf")}"`,
      },
    })
  } catch (error: unknown) {
    console.error("[public /v1/public/campaign-reports/[token]/pdf GET]", error)
    return jsonError("PDF generation failed", 500)
  }
}
