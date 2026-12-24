"use client"

import Link from "next/link"
import { CalendarClock, Eye, Wallet } from "lucide-react"
import {
  CAMPAIGN_STAGE_LABELS,
  briefCompleteness,
  campaignStage,
  groupByStage,
  type BriefField,
  type CampaignDto,
  type CampaignStage,
  type ReportCampaignRowDto,
} from "@workspace/ops-contracts"

import { FORMAT_LABELS, flightLabel, flightOf, shortDate, shortTimestamp } from "@workspace/ops-contracts/campaign-flight"
import { HEALTH_LABEL, HEALTH_TONE, compactOrDash, percentOrDash, rateTone } from "@workspace/ops-contracts/report-format"
import { Avatar, AvatarFallback } from "@workspace/ui/components/avatar"
import { KanbanBoard, type KanbanColumn } from "@workspace/ui/components/dashboard/kanban-board"
import { KpiStrip, type KpiItem } from "@workspace/ui/components/dashboard/kpi-strip"
import { ProgressBar } from "@workspace/ui/components/dashboard/progress-bar"
import { StatusPill, type StatusTone } from "@workspace/ui/components/dashboard/status-pill"
import { cn } from "@workspace/ui/lib/utils"

const STAGE_TONE: Record<CampaignStage, StatusTone> = {
  draft: "neutral",
  in_review: "warning",
  needs_changes: "serious",
  scheduled: "neutral",
  live: "good",
  completed: "good",
  closed: "neutral",
}

/** What an empty column says; a draft column also offers the way to fill it. */
const EMPTY_COLUMN: Partial<Record<CampaignStage, React.ReactNode>> = {
  draft: (
    <>
      No drafts in progress.{" "}
      <Link href="/campaigns/new" className="font-medium text-primary underline-offset-4 hover:underline">
        Start a campaign
      </Link>
    </>
  ),
  in_review: "Nothing waiting on our team.",
  needs_changes: "Nothing sent back.",
  scheduled: "Nothing scheduled yet.",
  live: "Nothing live right now.",
}

/** What the next step on a draft reads as, per missing part of the brief. */
const MISSING_STEP: Record<BriefField, string> = {
  name: "name it",
  market: "pick a market",
  format: "pick a format",
  budget: "set a budget",
  dates: "choose dates",
  creative: "add creative",
}

const RATE_TEXT = {
  good: "text-foreground",
  warning: "text-amber-700 dark:text-amber-300",
  serious: "text-destructive",
  neutral: "text-muted-foreground",
} as const

type Reports = Map<number, ReportCampaignRowDto> | null
/** Where the lifetime report figures stand: `off` when the viewer can't read reports. */
export type ReportsState = "off" | "loading" | "error" | "ready"

export function campaignHref(campaign: CampaignDto): string {
  return campaign.status === "draft" ? `/campaigns/new?id=${campaign.id}` : `/campaigns/${campaign.id}`
}

const stageOf = (c: CampaignDto) => campaignStage(c.status, c.flight_phase)

/** Plays only mean something once scheduled; before that a report row reads as zeros. */
function reportFor(reports: Reports, id: number): ReportCampaignRowDto | null {
  const row = reports?.get(id)
  return row && row.playsScheduled > 0 ? row : null
}

function daysSince(iso: string): number {
  return Math.floor((Date.now() - new Date(iso).getTime()) / 86_400_000)
}

function initials(name: string): string {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]!.toUpperCase())
    .join("")
}

function formatKes(value: string | number): string {
  return `KES ${Number(value).toLocaleString("en-KE", { maximumFractionDigits: 0 })}`
}

/** The one thing a card asks of the advertiser, on the cards that are waiting on them. */
function NextStep({ children }: { children: React.ReactNode }) {
  return <p className="text-xs font-medium text-primary">{children} →</p>
}

/**
 * The stage-specific middle of a card. The column already names the stage, so this carries
 * the one fact that stage is about: what's missing, how long it's waited, what was said,
 * when it starts, how it's delivering.
 */
function StageBody({ campaign, report }: { campaign: CampaignDto; report: ReportCampaignRowDto | null }) {
  switch (stageOf(campaign)) {
    case "draft": {
      const brief = briefCompleteness({ ...campaign, creative_count: campaign.creatives.length })
      const label = `Brief ${brief.filled} of ${brief.total}`
      const next = brief.missing[0]
      return (
        <div className="space-y-2">
          <div className="space-y-1.5">
            <ProgressBar value={brief.filled / brief.total} label={label} />
            <p className="text-xs text-muted-foreground">{label}</p>
          </div>
          <NextStep>{next ? `Next: ${MISSING_STEP[next]}` : "Ready to send for review"}</NextStep>
        </div>
      )
    }
    case "in_review": {
      const days = campaign.submitted_at ? daysSince(campaign.submitted_at) : 0
      return (
        <p className="text-xs text-muted-foreground">
          {days < 1 ? "Sent today" : `Waiting ${days}d`} for our team
        </p>
      )
    }
    case "needs_changes":
      return (
        <div className="space-y-2">
          <p className="line-clamp-2 text-xs text-foreground/80">
            {campaign.review_reason ?? "Our team asked for changes before this can be approved."}
          </p>
          <NextStep>Read the note and resubmit</NextStep>
        </div>
      )
    case "scheduled": {
      const flight = flightOf(campaign.starts_on, campaign.ends_on)
      return (
        <div className="flex items-center justify-between gap-2">
          <p className="text-xs text-muted-foreground">
            {flight.kind === "unscheduled" ? "No dates yet" : flightLabel(flight)}
          </p>
          <StatusPill tone={campaign.funded_at ? "good" : "warning"}>
            {campaign.funded_at ? "Funded" : "Not funded"}
          </StatusPill>
        </div>
      )
    }
    case "live": {
      // Time is neutral; only delivery carries a colour, so green always means "delivering".
      const flight = flightOf(campaign.starts_on, campaign.ends_on)
      const label = flightLabel(flight)
      const unhealthy = report && report.health.level !== "on_track"
      return (
        <div className="space-y-1.5">
          <ProgressBar value={flight.kind === "running" ? flight.fraction : 0} label={label} />
          <div className="flex items-center justify-between gap-2 text-xs">
            <p className="text-muted-foreground">{label}</p>
            {unhealthy ? (
              <StatusPill tone={HEALTH_TONE[report.health.level]}>{HEALTH_LABEL[report.health.level]}</StatusPill>
            ) : report ? (
              <p className={cn("tabular-nums", RATE_TEXT[rateTone(report.deliveryRate)])}>
                Delivered {percentOrDash(report.deliveryRate)}
              </p>
            ) : null}
          </div>
        </div>
      )
    }
    case "completed": {
      if (!report) return <p className="text-xs text-muted-foreground">Flight finished</p>
      const label = `Delivered ${percentOrDash(report.deliveryRate)}`
      return (
        <div className="space-y-1.5">
          <ProgressBar value={report.deliveryRate ?? 0} tone={rateTone(report.deliveryRate)} label={label} />
          <p className="text-xs text-muted-foreground">{label}</p>
        </div>
      )
    }
    case "closed":
      return (
        <p className="text-xs text-muted-foreground">
          {campaign.status === "cancelled" ? "Withdrawn. Nothing ran." : "Closed"}
        </p>
      )
  }
}

function reviewLine(campaign: CampaignDto): string | null {
  if (!campaign.reviewed_at) return null
  if (campaign.status === "approved") return `Approved by Admobi · ${shortTimestamp(campaign.reviewed_at)}`
  if (campaign.status === "changes_requested" || campaign.status === "rejected") {
    return `Reviewed by Admobi · ${shortTimestamp(campaign.reviewed_at)}`
  }
  return null
}

function BoardCard({
  campaign,
  report,
  showOwner,
}: {
  campaign: CampaignDto
  report: ReportCampaignRowDto | null
  showOwner: boolean
}) {
  const review = reviewLine(campaign)
  const owner = showOwner ? campaign.created_by_name : null
  return (
    <Link
      href={campaignHref(campaign)}
      className="relative block space-y-3 rounded-lg border bg-card p-3 transition-colors hover:bg-muted/30 focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none"
    >
      <div className="space-y-1">
        <div className="flex items-start justify-between gap-2">
          <p className="min-w-0 text-sm font-semibold leading-snug [overflow-wrap:anywhere]">{campaign.name}</p>
          {/* The column names the stage; a pill only where the column can't tell it apart. */}
          {campaign.status === "rejected" ? <StatusPill tone="serious">Rejected</StatusPill> : null}
        </div>
        <p className="truncate text-xs text-muted-foreground">
          {campaign.market ?? "Market not set"} · {FORMAT_LABELS[campaign.format] ?? campaign.format}
        </p>
      </div>
      <StageBody campaign={campaign} report={report} />
      <div className="flex items-center justify-between gap-2 text-xs text-muted-foreground">
        {report?.impressions.likely ? (
          <span className="inline-flex items-center gap-1 tabular-nums">
            <Eye className="size-3.5" aria-hidden />
            {compactOrDash(report.impressions.likely)}
            <span className="sr-only">estimated impressions</span>
          </span>
        ) : (
          <span className="tabular-nums">{campaign.budget_kes ? formatKes(campaign.budget_kes) : "No budget"}</span>
        )}
        {owner ? (
          <span className="inline-flex min-w-0 items-center gap-1.5">
            <Avatar size="sm">
              <AvatarFallback>{initials(owner)}</AvatarFallback>
            </Avatar>
            <span className="truncate">{owner}</span>
          </span>
        ) : null}
      </div>
      {review ? <p className="border-t pt-2 text-xs text-muted-foreground">{review}</p> : null}
    </Link>
  )
}

export function CampaignBoard({
  campaigns,
  reports,
  showOwner,
}: {
  campaigns: CampaignDto[]
  reports: Reports
  showOwner: boolean
}) {
  // A face on every card is noise when one person made them all.
  const owners = new Set(campaigns.map((c) => c.created_by_name).filter(Boolean))
  const columns: KanbanColumn<CampaignDto>[] = groupByStage(campaigns, stageOf).map((column) => {
    const attention = column.stage === "in_review" || column.stage === "needs_changes"
    const history = column.stage === "completed" || column.stage === "closed"
    return {
      id: column.stage,
      label: CAMPAIGN_STAGE_LABELS[column.stage],
      tone: STAGE_TONE[column.stage],
      total: column.total,
      items: column.items,
      // History starts folded and review columns fold when empty (the board's default). The
      // rest stay open even when empty, so the board isn't bare.
      collapsed: history ? true : attention ? undefined : false,
      attention,
      empty: EMPTY_COLUMN[column.stage],
    }
  })

  return (
    <KanbanBoard
      aria-label="Campaigns by stage"
      storageKey="admobi.campaigns.board.columns"
      columns={columns}
      getKey={(c) => c.id}
      renderCard={(c) => (
        <BoardCard campaign={c} report={reportFor(reports, c.id)} showOwner={showOwner && owners.size > 1} />
      )}
    />
  )
}

/**
 * Figures the board can't show at a glance. Stage counts live in the column headers, so
 * none are repeated here.
 */
export function CampaignStatStrip({
  campaigns,
  reports,
  reportsState,
}: {
  campaigns: CampaignDto[]
  reports: Reports
  reportsState: ReportsState
}) {
  const funded = campaigns.filter((c) => c.funded_at && c.budget_kes)
  const committed = funded.reduce((sum, c) => sum + Number(c.budget_kes), 0)
  const next = campaigns
    .filter((c) => stageOf(c) === "scheduled" && c.starts_on)
    .sort((a, b) => a.starts_on!.localeCompare(b.starts_on!))[0]

  const items: KpiItem[] = [
    {
      label: "Budget committed",
      value: formatKes(committed),
      note: funded.length === 1 ? "1 funded campaign" : `${funded.length} funded campaigns`,
      icon: <Wallet />,
    },
    {
      label: "Next flight",
      value: next ? shortDate(next.starts_on!) : "—",
      note: next ? <span className="block truncate">{next.name}</span> : "Nothing scheduled",
      icon: <CalendarClock />,
    },
  ]
  if (reportsState !== "off") {
    const impressions = [...(reports?.values() ?? [])].reduce((sum, row) => sum + (row.impressions.likely ?? 0), 0)
    items.push({
      label: "Est. impressions",
      value: reportsState === "ready" ? compactOrDash(impressions) : "—",
      note: reportsState === "ready" ? "All time" : reportsState === "loading" ? "Loading reports…" : "Reports unavailable",
      icon: <Eye />,
    })
  }

  return <KpiStrip variant="cards" columns={items.length as 2 | 3} items={items} />
}
