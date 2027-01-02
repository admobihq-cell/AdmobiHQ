"use client"

import { useEffect } from "react"
import { keepPreviousData, useQuery, useQueryClient } from "@tanstack/react-query"
import Link from "next/link"
import { toast } from "sonner"
import type { CampaignListItemDto, CampaignListQueryParams, PaginatedResponse } from "@workspace/ops-contracts"
import { ApiErrorBanner } from "@workspace/ui/components/api-error-banner"
import { formatApiError } from "@workspace/ops-api-client"

import { Button } from "@workspace/ui/components/button"
import { cn } from "@workspace/ui/lib/utils"
import { Money } from "@workspace/ui/components/private-amounts"
import { BookingsWaiting } from "@/components/bookings/bookings-waiting"
import { StatusBadge } from "@/components/entity/status-badge"
import { DataTable, type ColumnDef } from "@/components/ui/data-table"
import { BulkReviewActions } from "@/components/review/bulk-review-actions"
import { PageHero } from "@/components/ui/page-hero"
import { ListToolbar } from "@/components/entity/list-toolbar"
import { SavedViews } from "@/components/entity/saved-views"
import { BulkBar } from "@/components/ui/table-toolbar"
import { TablePagination } from "@/components/ui/table-pagination"
import { formatDateTime } from "@/lib/format"
import { exportListRows } from "@/lib/table-export"
import { useAddressValue, useListParams } from "@/lib/use-list-params"
import { useRowSelection } from "@/lib/use-row-selection"
import { useOpsClient } from "@/lib/ops-client"
import { CAMPAIGNS_PAGE } from "@/lib/entity-pages"
import { CampaignsCalendar } from "./campaigns-calendar"
import { CampaignFlags, CampaignsBoard, OPS_CAMPAIGNS_MODES, OpsCampaignsModeToggle, useOpsCampaignsMode, type OpsCampaignsMode } from "./campaigns-board"

function CampaignLink({
  id,
  className,
  children,
}: {
  id: number
  className: string
  children: React.ReactNode
}) {
  return (
    <Link href={`/campaigns/${id}`} className={className}>
      {children}
    </Link>
  )
}

function formatBudget(value: string | null): string {
  if (!value) return "—"
  return `KES ${Number(value).toLocaleString("en-KE")}`
}

function formatFlight(row: CampaignListItemDto): string {
  if (!row.starts_on || !row.ends_on) return "—"
  return `${row.starts_on} → ${row.ends_on}`
}

const columns: ColumnDef<CampaignListItemDto, any>[] = [
  {
    id: "submitted",
    header: "Submitted",
    meta: { cellClassName: "p-0" },
    cell: ({ row }) => (
      <CampaignLink id={row.original.id} className="block px-2 py-2 text-muted-foreground">
        {formatDateTime(row.original.submitted_at ?? row.original.created_at)}
      </CampaignLink>
    ),
  },
  {
    id: "name",
    header: "Campaign",
    meta: { cellClassName: "p-0" },
    cell: ({ row }) => (
      <CampaignLink id={row.original.id} className="block max-w-72 truncate px-2 py-2 font-medium">
        <span title={row.original.name}>{row.original.name}</span>
      </CampaignLink>
    ),
  },
  {
    id: "advertiser",
    header: "Advertiser",
    meta: { cellClassName: "p-0" },
    cell: ({ row }) => (
      <CampaignLink id={row.original.id} className="block max-w-56 truncate px-2 py-2">
        <span title={row.original.advertiser_org_name ?? row.original.contact_email ?? "—"}>{row.original.advertiser_org_name ?? row.original.contact_email ?? "—"}</span>
      </CampaignLink>
    ),
  },
  {
    id: "market",
    header: "Market",
    meta: { cellClassName: "p-0" },
    cell: ({ row }) => (
      <CampaignLink id={row.original.id} className="block max-w-40 truncate px-2 py-2">
        <span title={row.original.market ?? "—"}>{row.original.market ?? "—"}</span>
      </CampaignLink>
    ),
  },
  {
    id: "flight",
    header: "Flight",
    meta: { cellClassName: "p-0" },
    cell: ({ row }) => (
      <CampaignLink id={row.original.id} className="block px-2 py-2 tabular-nums">
        {formatFlight(row.original)}
      </CampaignLink>
    ),
  },
  {
    id: "budget",
    header: "Budget",
    meta: { cellClassName: "p-0" },
    cell: ({ row }) => (
      <CampaignLink id={row.original.id} className="block px-2 py-2 tabular-nums">
        <Money>{formatBudget(row.original.budget_kes)}</Money>
      </CampaignLink>
    ),
  },
  {
    id: "creatives",
    header: "Creative",
    meta: { cellClassName: "p-0" },
    cell: ({ row }) => (
      <CampaignLink id={row.original.id} className="block px-2 py-2 tabular-nums">
        {row.original.creative_count}
      </CampaignLink>
    ),
  },
  {
    id: "status",
    header: "Status",
    // Ops sees the raw review status; the advertiser-facing apps translate
    // "submitted" to "In queue". A reviewer wants the real column value.
    cell: ({ row }) => (
      <div className="flex flex-wrap items-center gap-1">
        <StatusBadge status={row.original.status} />
        <CampaignFlags item={row.original} />
      </div>
    ),
  },
]

export function CampaignsView({
  initialData,
}: {
  initialData: PaginatedResponse<CampaignListItemDto>
}) {
  const client = useOpsClient()
  const queryClient = useQueryClient()
  const list = useListParams("campaigns")
  const { page, pageSize, filters } = list
  const [usualMode, setUsualMode] = useOpsCampaignsMode()
  const [layout, setLayout] = useAddressValue<OpsCampaignsMode | "">("layout", "", OPS_CAMPAIGNS_MODES)
  // Only the table has filters and pages, so an address that holds any opens the table, whatever layout this
  // browser used last.
  const mode = layout || (list.bare ? usualMode : "table")

  const campaignsQuery = useQuery({
    queryKey: ["ops-campaigns", { page, pageSize, ...filters }],
    queryFn: () =>
      client.campaigns.list({
        page,
        pageSize,
        ...(filters as CampaignListQueryParams),
      }),
    initialData: list.fresh ? initialData : undefined,
    placeholderData: keepPreviousData,
  })
  // Until an answer for these filters arrives there is nothing to show: never the unfiltered first page.
  const data = campaignsQuery.data ?? { ...initialData, items: [], total: 0 }
  const failed = campaignsQuery.isError && !campaignsQuery.data
  const loading = campaignsQuery.isLoading

  useEffect(() => {
    if (campaignsQuery.isError) toast.error(formatApiError(campaignsQuery.error))
  }, [campaignsQuery.isError, campaignsQuery.error])

  const selection = useRowSelection(data.items, list.rowsKey)

  const ids = () => selection.selectedRows.map((row) => row.id)

  return (
    <div className="flex flex-1 flex-col gap-6">
      {failed ? (
        <ApiErrorBanner message={formatApiError(campaignsQuery.error)} onRetry={() => void campaignsQuery.refetch()} />
      ) : null}
      <PageHero
        title={CAMPAIGNS_PAGE.title}
        description={CAMPAIGNS_PAGE.description}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <OpsCampaignsModeToggle
              mode={mode}
              onChange={(next) => {
                setUsualMode(next)
                setLayout(next)
              }}
            />
            {/* Keeping the default view from opening must also keep the layout: any other mark opens the table. */}
            <SavedViews list={{ ...list, stay: () => setLayout(mode) }} canSave={mode === "table"} />
            <Button asChild>
              <Link href="/campaigns/book">Book for a customer</Link>
            </Button>
          </div>
        }
      />

      {mode === "board" ? (
        <CampaignsBoard
          onViewAll={(status) => list.openFilters({ status })}
        />
      ) : mode === "calendar" ? (
        <CampaignsCalendar />
      ) : mode === "bookings" ? (
        <BookingsWaiting />
      ) : (
        <>
      <ListToolbar
        list={list}
        listKey="campaigns"
        rows={data.items}
        total={data.total}
        stale={campaignsQuery.isPlaceholderData}
        placeholder="Search campaign, email or market…"
        views={false}
      />

      <BulkBar
        count={selection.count}
        onExport={(format) =>
          void exportListRows({ list: "campaigns", filters, format, rows: selection.selectedRows, scope: "selected", client })
        }
        onClear={selection.clear}
      >
        <BulkReviewActions
          count={selection.count}
          noun={selection.count === 1 ? "campaign" : "campaigns"}
          suspended={selection.selectedRows.filter((row) => row.org_suspended).length}
          onApprove={() => client.campaigns.bulkReview({ ids: ids(), decision: "approved" })}
          onReject={(reason) =>
            client.campaigns.bulkReview({ ids: ids(), decision: "rejected", reason })
          }
          onDone={() => {
            selection.clear()
            void queryClient.invalidateQueries({ queryKey: ["ops-campaigns"] })
          }}
        />
      </BulkBar>

      <div className="overflow-hidden rounded-lg border bg-card shadow-none">
        {data.items.length === 0 ? (
          <div className="py-10 text-center text-muted-foreground">
            {loading ? "Loading…" : failed ? "Couldn't load campaigns." : list.filtered ? "No campaigns match these filters." : "No campaigns yet."}
          </div>
        ) : (
          <DataTable
            columns={[selection.selectColumn, ...columns]}
            data={data.items}
            getRowId={(row) => String(row.id)}
            rowClassName={(row) => cn(selection.selectedIds.has(row.id) && "bg-muted/50")}
          />
        )}
      </div>

      {data.total > 0 ? (
        <TablePagination
          page={data.page}
          totalPages={data.totalPages}
          total={data.total}
          onPageChange={list.setPage}
          pageSize={pageSize}
          onPageSizeChange={list.setPageSize}
        />
      ) : null}
        </>
      )}
    </div>
  )
}
