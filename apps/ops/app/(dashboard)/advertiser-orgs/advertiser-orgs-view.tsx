"use client"

import { useEffect, useState } from "react"
import { keepPreviousData, useQuery } from "@tanstack/react-query"
import Link from "next/link"
import { ChevronRight } from "lucide-react"
import { toast } from "sonner"
import type { OpsAdvertiserOrgListItemDto, PaginatedResponse } from "@workspace/ops-contracts"
import { formatApiError } from "@workspace/ops-api-client"

import { formatKes } from "@workspace/ops-contracts"
import { Avatar, AvatarFallback, AvatarImage } from "@workspace/ui/components/avatar"
import { formatRelativeTime } from "@workspace/ui/lib/notifications"
import { cn } from "@workspace/ui/lib/utils"
import { DataTable, type ColumnDef } from "@/components/ui/data-table"
import { PageHero } from "@/components/ui/page-hero"
import { BulkBar, TableToolbar } from "@/components/ui/table-toolbar"
import { TablePagination } from "@/components/ui/table-pagination"
import { formatDateTime } from "@/lib/format"
import { useOpsClient } from "@/lib/ops-client"
import { exportTableRows, type ExportColumn, type ExportFormat } from "@/lib/table-export"
import { useDebouncedValue } from "@/lib/use-debounced-value"
import { useRowSelection } from "@/lib/use-row-selection"
import { ADVERTISER_ORGS_PAGE } from "@/lib/entity-pages"

function OrgLink({
  id,
  className,
  children,
}: {
  id: number
  className: string
  children: React.ReactNode
}) {
  return (
    <Link href={`/advertiser-orgs/${id}`} className={className}>
      {children}
    </Link>
  )
}

const initials = (name: string) =>
  name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]!.toUpperCase())
    .join("") || "?"

/** "3h ago", "6d ago", or the date once it is more than a week old. */
function ago(iso: string): string {
  const text = formatRelativeTime(iso)
  return /^\d+[mhd]$/.test(text) ? `${text} ago` : text
}

/** A count chip that goes quiet at zero, so the rows that have something stand out. */
function Count({ value, label }: { value: number; label: string }) {
  return (
    <span className={cn("tabular-nums", value === 0 && "text-muted-foreground")}>
      {value} <span className="text-muted-foreground">{label}{value === 1 ? "" : "s"}</span>
    </span>
  )
}

const columns: ColumnDef<OpsAdvertiserOrgListItemDto, unknown>[] = [
  {
    id: "name",
    header: "Organization",
    meta: { cellClassName: "p-0" },
    cell: ({ row }) => {
      const org = row.original
      // A deleted org has its billing details cleared on purpose — nothing to chase.
      const missing = org.deletedAt
        ? []
        : [!org.billingEmail && "No billing email", !org.hasTaxPin && "No KRA PIN"].filter(Boolean)
      return (
        <OrgLink id={org.id} className="flex min-w-64 items-center gap-3 px-2 py-2.5">
          <Avatar>
            {org.ownerImageUrl ? <AvatarImage src={org.ownerImageUrl} alt="" /> : null}
            <AvatarFallback className="font-medium">{initials(org.name)}</AvatarFallback>
          </Avatar>
          <span className="flex min-w-0 flex-col">
            <span className="truncate font-medium" title={org.name}>
              {org.name || "—"}
            </span>
            <span className="truncate text-xs text-muted-foreground">
              {org.billingEmail ?? org.ownerName ?? "No contact on file"}
            </span>
            {missing.length ? (
              <span className="mt-0.5 flex flex-wrap gap-1">
                {missing.map((m) => (
                  <span key={String(m)} className="rounded-full bg-amber-500/10 px-1.5 py-px text-[11px] font-medium text-amber-700 dark:text-amber-400">
                    {m}
                  </span>
                ))}
              </span>
            ) : null}
          </span>
        </OrgLink>
      )
    },
  },
  {
    id: "members",
    header: "Members",
    meta: { cellClassName: "p-0" },
    cell: ({ row }) => (
      <OrgLink id={row.original.id} className="block px-2 py-2">
        <Count value={row.original.memberCount} label="member" />
      </OrgLink>
    ),
  },
  {
    id: "campaigns",
    header: "Campaigns",
    meta: { cellClassName: "p-0" },
    cell: ({ row }) => {
      const { liveCampaignCount: live, campaignCount: total } = row.original
      return (
        <OrgLink id={row.original.id} className="flex items-center gap-2 px-2 py-2 tabular-nums">
          {live > 0 ? (
            <span className="rounded-full bg-emerald-500/10 px-2 py-0.5 text-xs font-medium text-emerald-700 dark:text-emerald-400">
              {live} live
            </span>
          ) : null}
          <span className={cn(total === 0 && "text-muted-foreground")}>
            {total} total
          </span>
        </OrgLink>
      )
    },
  },
  {
    id: "wallet",
    header: "Wallet",
    meta: { cellClassName: "p-0" },
    cell: ({ row }) => (
      <OrgLink
        id={row.original.id}
        className={cn("block px-2 py-2 tabular-nums", row.original.walletBalanceKes <= 0 && "text-muted-foreground")}
      >
        {formatKes(row.original.walletBalanceKes)}
      </OrgLink>
    ),
  },
  {
    id: "activity",
    header: "Last activity",
    meta: { cellClassName: "p-0" },
    cell: ({ row }) => (
      <OrgLink id={row.original.id} className="block px-2 py-2 text-muted-foreground">
        <span title={row.original.lastActivityAt ? formatDateTime(row.original.lastActivityAt) : undefined}>
          {row.original.lastActivityAt ? ago(row.original.lastActivityAt) : "None yet"}
        </span>
      </OrgLink>
    ),
  },
  {
    id: "created",
    header: "Created",
    meta: { cellClassName: "p-0" },
    cell: ({ row }) => (
      <OrgLink id={row.original.id} className="group flex items-center justify-between gap-2 px-2 py-2 text-muted-foreground">
        <span title={formatDateTime(row.original.createdAt)}>{ago(row.original.createdAt)}</span>
        <ChevronRight aria-hidden className="size-4 opacity-0 transition-opacity group-hover:opacity-100" />
      </OrgLink>
    ),
  },
]

const exportColumns: ExportColumn<OpsAdvertiserOrgListItemDto>[] = [
  { key: "name", header: "Name", value: (r) => r.name },
  { key: "members", header: "Members", value: (r) => r.memberCount },
  { key: "campaigns", header: "Campaigns", value: (r) => r.campaignCount },
  { key: "live", header: "Live campaigns", value: (r) => r.liveCampaignCount },
  { key: "wallet", header: "Wallet (KES)", value: (r) => r.walletBalanceKes },
  { key: "billingEmail", header: "Billing email", value: (r) => r.billingEmail },
  { key: "taxPin", header: "KRA PIN on file", value: (r) => (r.hasTaxPin ? "Yes" : "No") },
  { key: "activity", header: "Last activity", value: (r) => (r.lastActivityAt ? formatDateTime(r.lastActivityAt) : "") },
  { key: "created", header: "Created", value: (r) => formatDateTime(r.createdAt) },
]

const EMPTY: PaginatedResponse<OpsAdvertiserOrgListItemDto> = {
  items: [],
  total: 0,
  page: 1,
  pageSize: 20,
  totalPages: 0,
}

export function AdvertiserOrgsView() {
  const client = useOpsClient()
  const [search, setSearch] = useState("")
  const debouncedSearch = useDebouncedValue(search.trim())
  const [page, setPage] = useState(1)
  const [pageSize, setPageSize] = useState(20)

  const orgsQuery = useQuery({
    queryKey: ["ops-advertiser-orgs", { page, pageSize, search: debouncedSearch }],
    queryFn: () =>
      client.advertiserOrgs.list({
        page,
        pageSize,
        search: debouncedSearch || undefined,
      }),
    placeholderData: keepPreviousData,
  })
  const data = orgsQuery.data ?? EMPTY
  const loading = orgsQuery.isLoading

  useEffect(() => {
    if (orgsQuery.isError) toast.error(formatApiError(orgsQuery.error))
  }, [orgsQuery.isError, orgsQuery.error])

  const selection = useRowSelection(data.items, [page, pageSize, debouncedSearch])
  const exportRows = (
    format: ExportFormat,
    rows: OpsAdvertiserOrgListItemDto[],
    scope: "selected" | null,
  ) =>
    void exportTableRows({
      format,
      title: ADVERTISER_ORGS_PAGE.title,
      scope,
      columns: exportColumns,
      rows,
      // The list route itself requires the campaigns permission.
      entity: "campaigns",
      client,
    })

  return (
    <div className="flex flex-1 flex-col gap-6">
      <PageHero title={ADVERTISER_ORGS_PAGE.title} description={ADVERTISER_ORGS_PAGE.description} />

      <TableToolbar
        search={{
          value: search,
          onChange: (next) => {
            setSearch(next)
            setPage(1)
          },
          placeholder: "Search by organization name…",
        }}
        onExport={(format) => exportRows(format, data.items, null)}
        exportDisabled={!data.items.length}
      />

      <BulkBar
        count={selection.count}
        onExport={(format) => exportRows(format, selection.selectedRows, "selected")}
        onClear={selection.clear}
      />

      <div className="overflow-hidden rounded-lg border bg-card shadow-none">
        {data.items.length === 0 ? (
          <div className="py-10 text-center text-muted-foreground">
            {loading ? "Loading…" : "No advertiser organizations found."}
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
          onPageChange={setPage}
          pageSize={pageSize}
          onPageSizeChange={(size) => {
            setPageSize(size)
            setPage(1)
          }}
        />
      ) : null}
    </div>
  )
}
