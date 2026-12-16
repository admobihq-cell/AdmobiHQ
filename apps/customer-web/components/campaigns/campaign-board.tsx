"use client"

import Link from "next/link"
import { CircleCheck, Clock, Eye, MessageSquareWarning, Radio } from "lucide-react"
import {
  CAMPAIGN_STAGE_LABELS,
  briefCompleteness,
  campaignStage,
  groupByStage,
  type CampaignDto,
  type CampaignStage,
  type ReportCampaignRowDto,
} from "@workspace/ops-contracts"

import { CampaignStatusBadge } from "@/components/campaign-status-badge"
import { FORMAT_LABELS, flightLabel, flightOf, shortTimestamp } from "@/components/campaigns/flight"
import { HEALTH_LABEL, HEALTH_TONE, compactOrDash, percentOrDash } from "@/components/reports/format"
import { Avatar, AvatarFallback } from "@workspace/ui/components/avatar"
import { KanbanBoard, type KanbanColumn } from "@workspace/ui/components/dashboard/kanban-board"
import { KpiStrip } from "@workspace/ui/components/dashboard/kpi-strip"
import { ProgressBar } from "@workspace/ui/components/dashboard/progress-bar"
import { StatusPill, type StatusTone } from "@workspace/ui/components/dashboard/status-pill"

const STAGE_TONE: Record<CampaignStage, StatusTone> = {
  draft: "neutral",
  in_review: "warning",
  needs_changes: "serious",
  scheduled: "neutral",
  live: "good",
  completed: "good",
  closed: "neutral",
}

type Reports = Map<number, ReportCampaignRowDto> | null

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

/** The stage-specific middle of a card: a bar where there's a real fraction, otherwise one line. */
function StageBody({ campaign, report }: { campaign: CampaignDto; report: ReportCampaignRowDto | null }) {
  const stage = stageOf(campaign)
  switch (stage) {
    case "draft": {
      const brief = briefCompleteness({ ...campaign, creative_count: campaign.creatives.length })
      const label = `Brief ${brief.filled} of ${brief.total}`
      return (
        <div className="space-y-1.5">
          <ProgressBar value={brief.filled / brief.total} label={label} />
          <p className="text-xs text-muted-foreground">{label}</p>
        </div>
      )
    }
    case "in_review": {
      const days = campaign.submitted_at ? daysSince(campaign.submitted_at) : 0
      return (
        <p className="text-xs text-muted-foreground">
          {days < 1 ? "Waiting <1d" : `Waiting ${days}d`} for our team
        </p>
      )
    }
    case "needs_changes":
      return (
        <p className="line-clamp-2 text-xs text-destructive">
          {campaign.review_reason ?? "Our team asked for changes before this can be approved."}
        </p>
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
      const flight = flightOf(campaign.starts_on, campaign.ends_on)
      const label = flightLabel(flight)
      const unhealthy = report && report.health.level !== "on_track"
      return (
        <div className="space-y-1.5">
          <ProgressBar value={flight.kind === "running" ? flight.fraction : 0} tone="good" label={label} />
          <div className="flex items-center justify-between gap-2">
            <p className="text-xs text-muted-foreground">{label}</p>
            {unhealthy ? (
              <StatusPill tone={HEALTH_TONE[report.health.level]}>{HEALTH_LABEL[report.health.level]}</StatusPill>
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
          <ProgressBar value={report.deliveryRate ?? 0} tone="good" label={label} />
          <p className="text-xs text-muted-foreground">{label}</p>
        </div>
      )
    }
    case "closed":
      return <p className="text-xs text-muted-foreground">Withdrawn. Nothing ran.</p>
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
      <div className="flex items-start justify-between gap-2">
        <p className="min-w-0 text-sm font-semibold leading-snug [overflow-wrap:anywhere]">{campaign.name}</p>
        <CampaignStatusBadge status={campaign.status} flightPhase={campaign.flight_phase} />
      </div>
      <p className="truncate text-xs text-muted-foreground">
        {campaign.market ?? "Market not set"} · {FORMAT_LABELS[campaign.format] ?? campaign.format}
      </p>
      <StageBody campaign={campaign} report={report} />
      <div className="flex items-center justify-between gap-2 text-xs text-muted-foreground">
        {report?.impressions.likely != null ? (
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
  hideEmptyColumns,
}: {
  campaigns: CampaignDto[]
  reports: Reports
  showOwner: boolean
  hideEmptyColumns: boolean
}) {
  const columns: KanbanColumn<CampaignDto>[] = groupByStage(campaigns, stageOf)
    .filter((column) => !hideEmptyColumns || column.total > 0)
    .map((column) => ({
      id: column.stage,
      label: CAMPAIGN_STAGE_LABELS[column.stage],
      tone: STAGE_TONE[column.stage],
      total: column.total,
      items: column.items,
      // Closed always starts folded; the rest fold only when empty (the board's default).
      collapsed: column.stage === "closed" || undefined,
    }))

  return (
    <KanbanBoard
      aria-label="Campaigns by stage"
      columns={columns}
      getKey={(c) => c.id}
      renderCard={(c) => <BoardCard campaign={c} report={reportFor(reports, c.id)} showOwner={showOwner} />}
    />
  )
}

export function CampaignStatStrip({ campaigns, reports }: { campaigns: CampaignDto[]; reports: Reports }) {
  const count = (stage: CampaignStage) => campaigns.filter((c) => stageOf(c) === stage).length
  const impressions = reports
    ? [...reports.values()].reduce((sum, row) => sum + (row.impressions.likely ?? 0), 0)
    : null
  const committed = campaigns
    .filter((c) => c.funded_at && c.budget_kes)
    .reduce((sum, c) => sum + Number(c.budget_kes), 0)

  return (
    <KpiStrip
      variant="cards"
      columns={4}
      items={[
        { label: "Live now", value: count("live"), icon: <Radio /> },
        { label: "In review", value: count("in_review"), icon: <Clock /> },
        { label: "Needs your attention", value: count("needs_changes"), icon: <MessageSquareWarning /> },
        impressions != null
          ? { label: "Est. impressions", value: compactOrDash(impressions), note: "All time", icon: <Eye /> }
          : { label: "Budget committed", value: formatKes(committed), icon: <CircleCheck /> },
      ]}
    />
  )
}
