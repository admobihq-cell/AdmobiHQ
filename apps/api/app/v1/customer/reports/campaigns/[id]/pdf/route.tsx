import { NextResponse } from "next/server"

import { exportFileName } from "@workspace/ops-contracts"

import { reportRequest } from "@/lib/analytics/report-request"
import { jsonError, parseId } from "@/lib/api-utils"
import { campaignReportPdf, loadCampaignReport } from "@/lib/reports/campaign-report"

type Params = { params: Promise<{ id: string }> }

/**
 * One campaign's report as a PDF: the same numbers as the report page. Money is left out
 * without `billing:read`. Another org's id answers 404.
 */
export async function GET(req: Request, { params }: Params) {
  const id = parseId((await params).id)
  if (!id) return jsonError("Invalid id", 400)

  const url = new URL(req.url)
  url.searchParams.set("campaign", String(id))
  const request = await reportRequest(new Request(url, { headers: req.headers }))
  if (request.error) return request.error

  const { scope } = request
  const data = await loadCampaignReport({ ...scope, filters: { ...scope.filters, campaignId: id } }, { linked: true })
  if (!data) return jsonError("Not found", 404)

  try {
    return new NextResponse(Buffer.from(await campaignReportPdf(data)), {
      status: 200,
      headers: {
        "Content-Type": "application/pdf",
        "Content-Disposition": `attachment; filename="${exportFileName("campaign report", data.report.campaign.name, "pdf")}"`,
      },
    })
  } catch (error: unknown) {
    console.error("[customer /v1/customer/reports/campaigns/[id]/pdf GET]", error)
    return jsonError("PDF generation failed", 500)
  }
}
