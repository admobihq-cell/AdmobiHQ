import type { AdvertiserPermission, SupportLink, SupportLinkType } from "@workspace/ops-contracts"

import { listInvoices } from "@/lib/analytics/finance-queries"
import { listCustomerBillingDocuments } from "@/lib/billing/documents"
import { listOwnedCampaigns } from "@/lib/campaigns/campaign-store"
import { prisma } from "@/lib/prisma"

const day = (value: Date | string) =>
  new Date(value).toLocaleDateString("en-KE", { day: "numeric", month: "short", year: "numeric", timeZone: "Africa/Nairobi" })

const kes = (value: unknown) => `KES ${Number(value).toLocaleString("en-KE")}`

/**
 * What a caller may tag on a support case of this category. The create route
 * accepts only what this returns, so an id from another org, or a record the
 * member can't see, is never stored.
 *
 * `label` is saved on the case, which anyone with `support:read_all` can read,
 * so it carries no amounts. `hint` is for the picker only.
 */
export async function listSupportLinks(
  access: { orgId: number; permissions: Set<AdvertiserPermission> },
  category: string,
): Promise<SupportLink[]> {
  if (category === "campaign" && access.permissions.has("campaigns:read")) {
    const campaigns = await listOwnedCampaigns(access.orgId)
    return campaigns.map((c) => ({ type: "campaign", id: c.id, label: `Campaign #${c.id}: ${c.name}`, hint: c.status.replaceAll("_", " ") }))
  }
  if (category === "billing" && access.permissions.has("billing:read")) {
    const [payments, invoices, documents] = await Promise.all([
      prisma.payment.findMany({ where: { org_id: access.orgId }, orderBy: { created_at: "desc" }, take: 50 }),
      listInvoices(access.orgId),
      listCustomerBillingDocuments(access.orgId),
    ])
    return [
      ...payments.map((p) => ({
        type: "payment" as SupportLinkType,
        id: p.id,
        label: `Payment ${p.reference}, ${day(p.created_at)}`,
        hint: `${kes(p.amount_kes)}, ${p.status.replaceAll("_", " ")}`,
      })),
      ...invoices.map((i) => ({ type: "invoice" as SupportLinkType, id: i.id, label: `Invoice ${i.number}`, hint: kes(i.totalKes) })),
      ...documents.map((d) => ({
        type: "billing_document" as SupportLinkType,
        id: d.id,
        label: `${d.kind === "quote" ? "Quote" : "Invoice"} ${d.number}`,
        hint: kes(d.totalKes),
      })),
    ]
  }
  return []
}
