import type { FinanceSummaryDto, ReportCampaignRowDto, StatusTone } from "./analytics"
import { HEALTH_LABEL, HEALTH_TONE } from "./dashboard-format"
import { formatKes } from "./format"
import type { CampaignDto } from "./types"

export type AttentionItem = {
  title: string
  meta: string
  action: string
  tag: { label: string; tone: StatusTone }
  /** The same path on the web and in the mobile app. */
  href: string
}

const NEEDS_YOU = new Set(["rejected", "changes_requested"])

/**
 * What to do next. The org-level funding alert leads (only for people who may see billing),
 * then campaigns that aren't on track. Without report access it falls back to campaigns the
 * review team sent back, which every member can see.
 */
export function buildAttentionItems({
  finance,
  rows,
  campaigns,
}: {
  finance: FinanceSummaryDto | undefined
  rows: ReportCampaignRowDto[] | undefined
  campaigns: CampaignDto[]
}): AttentionItem[] {
  const items: AttentionItem[] = []

  if (finance?.funding.level === "short") {
    items.push({
      title: `Short ${formatKes(-(finance.availableKes ?? 0))}`,
      meta: "Your active budgets are more than your balance",
      action: "Top up",
      tag: { label: "Funds", tone: "serious" },
      href: "/billing",
    })
  } else if (finance?.funding.level === "low") {
    items.push({
      title: "Funds are running low",
      meta: finance.funding.runwayDays === null ? "Top up to keep campaigns running" : `About ${finance.funding.runwayDays} day${finance.funding.runwayDays === 1 ? "" : "s"} left at this pace`,
      action: "Top up",
      tag: { label: "Funds", tone: "warning" },
      href: "/billing",
    })
  }

  if (rows) {
    for (const row of rows.filter((r) => r.health.level !== "on_track")) {
      items.push({
        title: row.name,
        meta: row.health.reason,
        action: row.health.nextAction ?? "Open",
        tag: { label: HEALTH_LABEL[row.health.level], tone: HEALTH_TONE[row.health.level] },
        href: `/campaigns/${row.id}`,
      })
    }
  } else {
    for (const c of campaigns.filter((x) => NEEDS_YOU.has(x.status))) {
      items.push({
        title: c.name,
        meta: c.status === "rejected" ? "Rejected in review" : "Changes requested in review",
        action: "Open the review reason",
        tag: { label: "Action needed", tone: "serious" },
        href: `/campaigns/${c.id}`,
      })
    }
  }
  return items
}
