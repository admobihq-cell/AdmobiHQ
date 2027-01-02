import type { NextResponse } from "next/server"

import { SHARE_LINK_DAYS, toDayIso, type PublicCampaignReportDto, type ReportShareLinkCreatedDto, type ReportShareLinkDto } from "@workspace/ops-contracts"

import { restrictionNow } from "@/lib/access/restrictions"
import { resolveCustomerIdentities } from "@/lib/advertiser/advertiser-org"
import { jsonError } from "@/lib/api-utils"
import { lockOrg } from "@/lib/payments/funding"
import { flagLaunchedAt } from "@/lib/platform-flags"
import { prisma } from "@/lib/prisma"
import { checkRateLimit } from "@/lib/rate-limit"
import { appUrl } from "@/lib/reports/app-url"
import { flightAsRange, loadCampaignReport, type CampaignReportData } from "@/lib/reports/campaign-report"
import { generateAccessToken, hashAccessToken } from "@/lib/support/support-token"

type Row = { id: number; created_by: string; created_at: Date; expires_at: Date; revoked_at: Date | null }

const toDto = (row: Row, createdByName: string | null): ReportShareLinkDto => ({
  id: row.id,
  createdByName,
  createdAt: row.created_at.toISOString(),
  expiresAt: row.expires_at.toISOString(),
  revokedAt: row.revoked_at?.toISOString() ?? null,
})

/** Newest first, with cancelled and expired ones. Never the address: only its hash is stored. */
export async function listShareLinks(orgId: number, campaignId: number): Promise<ReportShareLinkDto[]> {
  const rows = await prisma.reportShareLink.findMany({ where: { campaign_id: campaignId, org_id: orgId }, orderBy: { id: "desc" }, take: 100 })
  const people = await resolveCustomerIdentities(rows.map((row) => row.created_by), { orgId })
  return rows.map((row) => toDto(row, people.get(row.created_by)?.name ?? null))
}

export async function createShareLink(orgId: number, campaignId: number, userId: string): Promise<ReportShareLinkCreatedDto> {
  const token = generateAccessToken()
  const row = await prisma.$transaction(async (tx) => {
    // The row points at both, and Postgres would hold the campaign first. Payments lock them in this order.
    await lockOrg(tx, orgId)
    return tx.reportShareLink.create({
      data: {
        campaign_id: campaignId,
        org_id: orgId,
        token_hash: hashAccessToken(token),
        created_by: userId,
        expires_at: new Date(Date.now() + SHARE_LINK_DAYS * 86_400_000),
      },
    })
  }, { maxWait: 10_000, timeout: 20_000 })
  const people = await resolveCustomerIdentities([userId], { orgId })
  return { ...toDto(row, people.get(userId)?.name ?? null), url: appUrl(`/report/${token}`) }
}

/** False when this campaign has no such link. Cancelling twice keeps the first time. */
export async function revokeShareLink(orgId: number, campaignId: number, linkId: number): Promise<boolean> {
  const where = { id: linkId, campaign_id: campaignId, org_id: orgId }
  await prisma.reportShareLink.updateMany({ where: { ...where, revoked_at: null }, data: { revoked_at: new Date() } })
  return (await prisma.reportShareLink.count({ where })) > 0
}

/** Nothing may keep a copy, list it in a search engine, or pass the address on. */
export const PUBLIC_REPORT_HEADERS = { "Cache-Control": "no-store", "X-Robots-Tag": "noindex, nofollow", "Referrer-Policy": "no-referrer" }

type Opened = { data: CampaignReportData; orgName: string; expiresAt: Date; error?: undefined } | { data?: undefined; error: NextResponse }

/**
 * The guard of both public report routes: the link is the credential, and it opens one campaign, without money and
 * without the campaigns linked to it. Unknown, expired, cancelled and deleted all get the same 404, and so does any while
 * the organization is suspended. The link works again after.
 */
export async function openSharedReport(req: Request, token: string, { pdf }: { pdf: boolean }): Promise<Opened> {
  const limited = await checkRateLimit(req, "report-link", { limit: 60, windowSeconds: 60 })
  if (limited) return { error: limited }
  const gone = () => jsonError("This link no longer works. Ask whoever sent it for a new one.", 404)

  const hash = hashAccessToken(token)
  const link = await prisma.reportShareLink.findUnique({
    where: { token_hash: hash },
    include: { campaign: { select: { org_id: true, status: true, starts_on: true, ends_on: true } }, org: { select: { name: true, deleted_at: true } } },
  })
  const c = link?.campaign
  if (!link || link.revoked_at || link.expires_at <= new Date() || link.org.deleted_at || c?.org_id !== link.org_id || c.status !== "approved" || !c.starts_on || !c.ends_on) {
    // A run of these is someone guessing links.
    console.warn("[authz] report link not found")
    return { error: gone() }
  }
  if (!(await flagLaunchedAt("campaign_reports"))) return { error: gone() }
  if (await restrictionNow("org", link.org_id)) return { error: gone() }
  if (pdf) {
    // Making a PDF is slow, so each link has its own limit.
    const capped = await checkRateLimit(req, "report-link-pdf", { limit: 10, windowSeconds: 60, identifier: hash })
    if (capped) return { error: capped }
  }
  const data = await loadCampaignReport(
    { orgId: link.org_id, canSeeMoney: false, range: flightAsRange(toDayIso(c.starts_on), toDayIso(c.ends_on)), filters: { campaignId: link.campaign_id } },
    { linked: false },
  )
  return data ? { data, orgName: link.org.name, expiresAt: link.expires_at } : { error: gone() }
}

/** Field by field, so nothing added to the report later can slip out. */
export const toPublicReport = ({ data, orgName, expiresAt }: Extract<Opened, { orgName: string }>): PublicCampaignReportDto => ({
  campaignName: data.report.campaign.name,
  orgName,
  market: data.report.campaign.market,
  format: data.report.campaign.format ?? "",
  startsOn: data.report.campaign.startsOn,
  endsOn: data.report.campaign.endsOn,
  playsBooked: data.playsBooked,
  playsDelivered: data.playsDelivered,
  deliveryRate: data.deliveryRate,
  artwork: data.artwork,
  asOf: new Date().toISOString(),
  expiresAt: expiresAt.toISOString(),
})
