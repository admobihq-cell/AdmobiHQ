import { NextResponse } from "next/server"

import { exportFileName } from "@workspace/ops-contracts"

import { getProofOfPlayStats } from "@/lib/analytics/report-queries"
import { jsonError, parseId, requireCustomerPermissionAccess } from "@/lib/api-utils"
import { loadCompany } from "@/lib/billing/company"
import { buildProofOfPlay } from "@/lib/campaigns/campaign-statement"
import { getOwnedCampaign } from "@/lib/campaigns/campaign-store"
import { latin1 } from "@/lib/pdf/latin1"
import { CampaignStatementPdf } from "@/lib/pdf/templates/campaign-statement-pdf"
import { CUSTOMER_PDF_FOOTER } from "@/lib/pdf/primitives/brand"
import { renderPdf } from "@/lib/pdf/render-pdf"

type Params = { params: Promise<{ id: string }> }

/**
 * Proof-of-play statement for one campaign, as a PDF.
 *
 * Only an approved campaign with a flight has anything to prove: a draft or a
 * campaign still in review has never run, so the route refuses rather than
 * issuing a document that says a day was delivered when nothing was booked.
 */
export async function GET(_req: Request, { params }: Params) {
  const auth = await requireCustomerPermissionAccess("reports:read", { allow: "suspended_org" })
  if (auth.error) return auth.error

  const id = parseId((await params).id)
  if (!id) return jsonError("Invalid id", 400)

  const campaign = await getOwnedCampaign(auth.access.orgId, id)
  if (!campaign) return jsonError("Not found", 404)
  if (campaign.status !== "approved" || !campaign.starts_on || !campaign.ends_on) {
    return jsonError("Proof of play is available once a campaign is approved and scheduled", 409)
  }

  const statement = buildProofOfPlay(campaign, {
    generatedAt: new Date().toLocaleDateString("en-KE", {
      timeZone: "Africa/Nairobi",
      year: "numeric",
      month: "short",
      day: "numeric",
    }),
    creativeCount: campaign.creatives.length,
    stats: await getProofOfPlayStats(auth.access.orgId, campaign.id),
  })

  try {
    const bytes = await renderPdf(
      <CampaignStatementPdf company={await loadCompany()} title="Proof of play" {...statement} />,
      {
        footer: CUSTOMER_PDF_FOOTER,
        metadata: {
          title: `Admobi — Proof of play — ${latin1(campaign.name)}`,
          authors: ["Admobi"],
          creationDate: new Date().toISOString().slice(0, 10),
        },
      },
    )
    return new NextResponse(Buffer.from(bytes), {
      status: 200,
      headers: {
        "Content-Type": "application/pdf",
        // Named for the campaign, not its id: this is evidence of delivery that
        // an advertiser files and comes back to. exportFileName slugifies, so a
        // campaign name cannot break out of the quoted filename here.
        "Content-Disposition": `attachment; filename="${exportFileName("proof of play", campaign.name, "pdf")}"`,
      },
    })
  } catch (error: unknown) {
    console.error("[customer /v1/customer/campaigns/[id]/proof-of-play GET]", error)
    return jsonError("PDF generation failed", 500)
  }
}
