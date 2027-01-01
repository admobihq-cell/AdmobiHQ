"use client"

import { useEffect, useState } from "react"
import Link from "next/link"
import { useQuery, useQueryClient } from "@tanstack/react-query"
import { toast } from "sonner"
import { CalendarArrowDown, CalendarArrowUp, CalendarDays, Check, Clock, KanbanSquare, PhoneCall, Rows3, Wallet } from "lucide-react"
import {
  CAMPAIGN_STAGE_LABELS,
  nairobiDay,
  type CampaignBoardItemDto,
  type CampaignListItemDto,
  OPS_CREATIVE_CHANGE_LABELS,
  type CampaignStage,
} from "@workspace/ops-contracts"
import { ORG_SUSPENDED_APPROVE } from "@workspace/ops-contracts/account-control-ui"
import { formatApiError } from "@workspace/ops-api-client"

import { ApiErrorBanner } from "@workspace/ui/components/api-error-banner"
import { Button } from "@workspace/ui/components/button"
import { KanbanBoard, KanbanBoardSkeleton, type KanbanColumn } from "@workspace/ui/components/dashboard/kanban-board"
import { KpiStripSkeleton } from "@workspace/ui/components/dashboard/dashboard-skeletons"
import { KpiStrip } from "@workspace/ui/components/dashboard/kpi-strip"
import { ProgressBar } from "@workspace/ui/components/dashboard/progress-bar"
import { StatusPill, type StatusTone } from "@workspace/ui/components/dashboard/status-pill"
import { cn } from "@workspace/ui/lib/utils"
import { StaffEmail } from "@/components/staff-email"
import { StatusBadge } from "@/components/entity/status-badge"
import { RequestChangesDialog } from "@/components/review/request-changes-dialog"
import { formatLabel } from "@/lib/format"
import { useOpsClient } from "@/lib/ops-client"

export const OPS_CAMPAIGNS_MODES = ["board", "table", "calendar", "bookings"] as const
export type OpsCampaignsMode = (typeof OPS_CAMPAIGNS_MODES)[number]

const MODE_KEY = "admobi.ops.campaigns.view"

/** Read after mount: the server render has no localStorage. */
export function useOpsCampaignsMode() {
  const [mode, setMode] = useState<OpsCampaignsMode>("board")
  useEffect(() => {
    const stored = window.localStorage.getItem(MODE_KEY)
    const known = OPS_CAMPAIGNS_MODES.find((value) => value === stored)
    if (known) setMode(known)
  }, [])
  const change = (next: OpsCampaignsMode) => {
    setMode(next)
    window.localStorage.setItem(MODE_KEY, next)
  }
  return [mode, change] as const
}

export function OpsCampaignsModeToggle({
  mode,
  onChange,
}: {
  mode: OpsCampaignsMode
  onChange: (mode: OpsCampaignsMode) => void
}) {
  const options = [
    { value: "board" as const, label: "Board", icon: KanbanSquare },
    { value: "table" as const, label: "Table", icon: Rows3 },
    { value: "calendar" as const, label: "Calendar", icon: CalendarDays },
    { value: "bookings" as const, label: "Waiting", icon: PhoneCall },
  ]
  return (
    <div role="group" aria-label="Campaign layout" className="inline-flex w-fit max-w-full gap-1 overflow-x-auto rounded-lg bg-muted p-1">
      {options.map(({ value, label, icon: Icon }) => (
        <button
          key={value}
          type="button"
          aria-pressed={mode === value}
          onClick={() => onChange(value)}
          className={cn(
            "inline-flex items-center gap-1.5 rounded-md px-2.5 py-1.5 text-sm font-medium transition-colors",
            mode === value ? "bg-background text-foreground shadow-sm" : "text-muted-foreground hover:text-foreground",
          )}
        >
          <Icon className="size-3.5" aria-hidden />
          {label}
        </button>
      ))}
    </div>
  )
}

const STAGE_TONE: Record<CampaignStage, StatusTone> = {
  draft: "neutral",
  in_review: "warning",
  needs_changes: "serious",
  scheduled: "neutral",
  live: "good",
  completed: "good",
  closed: "neutral",
}

/** The table filter "View all" opens for a column. */
const STAGE_STATUS: Partial<Record<CampaignStage, string>> = {
  in_review: "submitted",
  needs_changes: "changes_requested",
  scheduled: "approved",
  live: "approved",
  completed: "approved",
  closed: "cancelled",
}

const EMPTY_COLUMN: Partial<Record<CampaignStage, string>> = {
  in_review: "Nothing to review.",
  needs_changes: "Nothing waiting on an advertiser.",
  scheduled: "Nothing scheduled.",
  live: "Nothing live right now.",
}

const DAY_MS = 86_400_000
const daysBetween = (from: string, to: string) =>
  Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / DAY_MS)
const daysSince = (iso: string) => Math.floor((Date.now() - new Date(iso).getTime()) / DAY_MS)
const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`
const shortDay = (iso: string) =>
  new Date(iso).toLocaleDateString("en-KE", { day: "numeric", month: "short", timeZone: "Africa/Nairobi" })
const kes = (value: string | null) =>
  value ? `KES ${Number(value).toLocaleString("en-KE", { maximumFractionDigits: 0 })}` : "No budget"

function StageBody({ item, stage }: { item: CampaignBoardItemDto; stage: CampaignStage }) {
  const today = nairobiDay(new Date())
  switch (stage) {
    case "in_review": {
      const days = item.submitted_at ? daysSince(item.submitted_at) : 0
      return (
        <p className={cn("text-xs", days >= 3 ? "font-medium text-destructive" : "text-muted-foreground")}>
          {days < 1 ? "Waiting <1d" : `Waiting ${days}d`}
        </p>
      )
    }
    case "needs_changes": {
      const days = item.reviewed_at ? daysSince(item.reviewed_at) : 0
      return (
        <div className="space-y-1">
          <p className="line-clamp-2 text-xs text-foreground/80">{item.review_reason ?? "Sent back"}</p>
          <p className="text-xs text-muted-foreground">
            Waiting on advertiser{days < 1 ? "" : ` · ${days}d`}
          </p>
        </div>
      )
    }
    case "scheduled":
      return (
        <div className="flex items-center justify-between gap-2">
          <p className="text-xs text-muted-foreground">
            {item.starts_on ? `Starts in ${plural(Math.max(daysBetween(today, item.starts_on), 0), "day")}` : "No dates yet"}
          </p>
          <StatusPill tone={item.funded_at ? "good" : "warning"}>{item.funded_at ? "Funded" : "Not funded"}</StatusPill>
        </div>
      )
    case "live": {
      if (!item.starts_on || !item.ends_on) return null
      const total = daysBetween(item.starts_on, item.ends_on) + 1
      const day = daysBetween(item.starts_on, today) + 1
      const label = `Day ${day} of ${total}`
      return (
        <div className="space-y-1.5">
          <ProgressBar value={day / total} label={label} />
          <p className="text-xs text-muted-foreground">{label}</p>
        </div>
      )
    }
    case "completed":
      return <p className="text-xs text-muted-foreground">Flight ended {item.ends_on ? shortDay(item.ends_on) : ""}</p>
    default:
      return null
  }
}

/** What needs a look besides the review itself. */
export function CampaignFlags({ item }: { item: CampaignListItemDto }) {
  return (
    <>
      {item.artwork_change ? <StatusPill tone="warning">{OPS_CREATIVE_CHANGE_LABELS[item.artwork_change]}</StatusPill> : null}
      {item.status === "submitted" && item.adds_budget ? <StatusPill tone="neutral">Adds budget</StatusPill> : null}
      {item.org_suspended ? <StatusPill tone="serious">Organization suspended</StatusPill> : null}
    </>
  )
}

function BoardCard({
  item,
  stage,
  onApprove,
  onRequestChanges,
  busy,
}: {
  item: CampaignBoardItemDto
  stage: CampaignStage
  onApprove: () => void
  onRequestChanges: () => void
  busy: boolean
}) {
  // Stretched link: the name's ::after covers the card, the review buttons sit above it
  // (a button can't live inside a link).
  return (
    <div className="relative space-y-3 rounded-lg border bg-card p-3 transition-colors focus-within:ring-3 focus-within:ring-ring/50 hover:bg-muted/30">
      <div className="flex items-start justify-between gap-2">
        <Link
          href={`/campaigns/${item.id}`}
          className="min-w-0 text-sm font-semibold leading-snug [overflow-wrap:anywhere] after:absolute after:inset-0 focus-visible:outline-none"
        >
          {item.name}
        </Link>
        {/* The column names the stage; a badge only where the column can't tell it apart. */}
        {item.status === "rejected" ? (
          <StatusPill tone="serious">Rejected</StatusPill>
        ) : stage === "closed" ? (
          <StatusBadge status={item.status} />
        ) : null}
      </div>
      <p className="line-clamp-2 text-xs text-muted-foreground">
        {[item.advertiser_org_name ?? item.contact_email, item.market, formatLabel(item.format)].filter(Boolean).join(" · ")}
      </p>
      {item.artwork_change || item.org_suspended || (item.status === "submitted" && item.adds_budget) ? (
        <div className="flex flex-wrap gap-1">
          <CampaignFlags item={item} />
        </div>
      ) : null}
      <StageBody item={item} stage={stage} />
      <div className="flex items-center justify-between gap-2 text-xs text-muted-foreground tabular-nums">
        <span>{kes(item.budget_kes)}</span>
        {stage !== "scheduled" && stage !== "in_review" ? (
          <span>{item.funded_at ? "Funded" : "Not funded"}</span>
        ) : null}
      </div>
      {item.reviewed_at && item.reviewed_by_email ? (
        <p className="truncate border-t pt-2 text-xs text-muted-foreground">
          {item.status === "approved" ? "Approved" : "Reviewed"} by <StaffEmail email={item.reviewed_by_email} /> · {shortDay(item.reviewed_at)}
        </p>
      ) : null}
      {stage === "in_review" ? (
        <div className="relative z-10 flex flex-wrap gap-2 border-t pt-2">
          <Button
            size="sm"
            className="flex-1"
            loading={busy}
            loadingText="Approving…"
            disabled={item.org_suspended}
            aria-describedby={item.org_suspended ? `suspended-${item.id}` : undefined}
            onClick={onApprove}
          >
            <Check data-icon="inline-start" />
            Approve
          </Button>
          <Button
            size="sm"
            variant="outline"
            className="flex-1"
            disabled={busy}
            onClick={onRequestChanges}
          >
            Request changes
          </Button>
          {item.org_suspended ? (
            <p id={`suspended-${item.id}`} className="basis-full text-xs text-muted-foreground">
              {ORG_SUSPENDED_APPROVE}
            </p>
          ) : null}
        </div>
      ) : null}
    </div>
  )
}

export function CampaignsBoard({ onViewAll }: { onViewAll: (status: string) => void }) {
  const client = useOpsClient()
  const queryClient = useQueryClient()
  // Under the list's key, so live updates and table-side decisions refresh it too.
  const boardQuery = useQuery({ queryKey: ["ops-campaigns", "board"], queryFn: () => client.campaigns.board() })
  const [approving, setApproving] = useState<number | null>(null)
  const [sendingBack, setSendingBack] = useState<CampaignBoardItemDto | null>(null)

  useEffect(() => {
    if (boardQuery.isError) toast.error(formatApiError(boardQuery.error))
  }, [boardQuery.isError, boardQuery.error])

  const refresh = () => queryClient.invalidateQueries({ queryKey: ["ops-campaigns"] })

  async function approve(item: CampaignBoardItemDto) {
    setApproving(item.id)
    try {
      await client.campaigns.review(item.id, { decision: "approved" })
      toast.success("Campaign approved")
    } catch (e) {
      // Someone may have decided first; the refresh shows where it stands now.
      toast.error(formatApiError(e))
    } finally {
      setApproving(null)
      void refresh()
    }
  }

  async function requestChanges(item: CampaignBoardItemDto, reason: string) {
    try {
      await client.campaigns.review(item.id, { decision: "changes_requested", reason })
      toast.success("Changes requested")
    } catch (e) {
      toast.error(formatApiError(e))
      throw e
    } finally {
      void refresh()
    }
  }

  if (boardQuery.isError && !boardQuery.data) {
    return <ApiErrorBanner message={formatApiError(boardQuery.error)} onRetry={() => void boardQuery.refetch()} />
  }
  if (!boardQuery.data) {
    return <CampaignsBoardBodySkeleton />
  }

  const data = boardQuery.data
  const column = (stage: CampaignStage) => data.columns.find((c) => c.stage === stage)
  const inReview = column("in_review")
  // ponytail: oldest / starting / ending count only the loaded (capped at 50) cards; can under-read past 50 a column — add these figures to the board payload then.
  const oldest = inReview?.items.reduce<number | null>((max, i) => {
    if (!i.submitted_at) return max
    const age = daysSince(i.submitted_at)
    return max == null || age > max ? age : max
  }, null)
  const unfunded = column("scheduled")?.items.filter((i) => !i.funded_at).length ?? 0
  const today = nairobiDay(new Date())
  const withinWeek = (day: string | null) => day != null && daysBetween(today, day) >= 0 && daysBetween(today, day) < 7
  const starting = column("scheduled")?.items.filter((i) => withinWeek(i.starts_on)).length ?? 0
  const ending = column("live")?.items.filter((i) => withinWeek(i.ends_on)).length ?? 0

  const columns: KanbanColumn<CampaignBoardItemDto & { stage: CampaignStage }>[] = data.columns.map((c) => {
    const status = STAGE_STATUS[c.stage]
    const attention = c.stage === "in_review" || c.stage === "needs_changes"
    const history = c.stage === "completed" || c.stage === "closed"
    return {
      id: c.stage,
      label: CAMPAIGN_STAGE_LABELS[c.stage],
      tone: STAGE_TONE[c.stage],
      total: c.total,
      items: c.items.map((item) => ({ ...item, stage: c.stage })),
      // Review columns fold when empty; Scheduled and Live stay open either way.
      collapsed: history ? true : attention ? undefined : false,
      attention,
      empty: EMPTY_COLUMN[c.stage],
      footer:
        c.total > c.items.length && status ? (
          <Button variant="ghost" size="sm" onClick={() => onViewAll(status)}>
            {/* Names the status it opens: the table filters one status, so a column
                spanning several (Needs changes, the approved stages) wouldn't match a count. */}
            View {formatLabel(status).toLowerCase()} in table
          </Button>
        ) : null,
    }
  })

  return (
    <div className="flex flex-col gap-6">
      <KpiStrip
        variant="cards"
        columns={4}
        items={[
          // Column headers already count each stage; these are what the columns don't show.
          { label: "Oldest in queue", value: oldest == null ? "—" : `${oldest}d`, note: oldest == null ? "Queue is clear" : "Waiting for review", icon: <Clock /> },
          { label: "Approved, not funded", value: unfunded, note: "Can't go live yet", icon: <Wallet /> },
          { label: "Starting this week", value: starting, note: "Next 7 days", icon: <CalendarArrowUp /> },
          { label: "Ending this week", value: ending, note: "Next 7 days", icon: <CalendarArrowDown /> },
        ]}
      />
      <KanbanBoard
        aria-label="Campaigns by stage"
        storageKey="admobi.ops.campaigns.board.columns"
        columns={columns}
        getKey={(i) => i.id}
        renderCard={(item) => (
          <BoardCard
            item={item}
            stage={item.stage}
            busy={approving === item.id}
            onApprove={() => void approve(item)}
            onRequestChanges={() => setSendingBack(item)}
          />
        )}
      />
      <RequestChangesDialog
        open={sendingBack !== null}
        onOpenChange={(open) => !open && setSendingBack(null)}
        campaignName={sendingBack?.name ?? ""}
        onConfirm={(reason) => requestChanges(sendingBack!, reason)}
      />
    </div>
  )
}

/** Stat tiles + board, as the board renders them. Ops has no draft column, so six slots. */
export function CampaignsBoardBodySkeleton() {
  return (
    <div className="flex flex-col gap-6">
      <KpiStripSkeleton variant="cards" cells={4} columns={4} />
      <KanbanBoardSkeleton cards={[0, 0, 2, 3, 0, 0]} />
    </div>
  )
}
