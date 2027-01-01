"use client"

import { useEffect } from "react"
import { keepPreviousData, useQuery } from "@tanstack/react-query"
import { History, Loader2, RefreshCw } from "lucide-react"
import { toast } from "sonner"

import {
  auditEntityLabel,
  formatLabel,
  type AuditEventDto,
} from "@workspace/ops-contracts"
import { formatApiError } from "@workspace/ops-api-client"

import { Badge } from "@workspace/ui/components/badge"
import { Button } from "@workspace/ui/components/button"
import { cn } from "@workspace/ui/lib/utils"
import {
  DataTable,
  DataTableSortHeader,
  type ColumnDef,
} from "@/components/ui/data-table"
import { PageHero } from "@/components/ui/page-hero"
import { ListToolbar } from "@/components/entity/list-toolbar"
import { BulkBar } from "@/components/ui/table-toolbar"
import { TablePagination } from "@/components/ui/table-pagination"
import { formatDateTime, truncate } from "@/lib/format"
import { StaffEmail } from "@/components/staff-email"
import { useOpsClient } from "@/lib/ops-client"
import { exportListRows } from "@/lib/table-export"
import { useListParams } from "@/lib/use-list-params"
import { useRowSelection } from "@/lib/use-row-selection"

const columns: ColumnDef<AuditEventDto, any>[] = [
  {
    accessorKey: "created_at",
    meta: { className: "w-36 whitespace-normal" },
    header: ({ column }) => (
      <DataTableSortHeader
        label="When"
        sorted={column.getIsSorted()}
        onToggle={() => column.toggleSorting(column.getIsSorted() === "asc")}
      />
    ),
    cell: ({ row }) => (
      <span className="text-muted-foreground">{formatDateTime(row.original.created_at)}</span>
    ),
  },
  {
    id: "actor",
    header: "Actor",
    meta: { className: "w-[28%] whitespace-normal break-words" },
    cell: ({ row }) => (
      <div className="flex flex-col gap-0.5">
        <span className="text-sm font-medium">
          {row.original.actor_email && row.original.actor_type === "ops_user" ? (
            <StaffEmail email={row.original.actor_email} />
          ) : (
            (row.original.actor_email ?? "—")
          )}
        </span>
        <span className="text-xs text-muted-foreground">
          {formatLabel(row.original.actor_type)}
          {row.original.app ? ` · ${row.original.app}` : ""}
        </span>
      </div>
    ),
  },
  {
    id: "change",
    header: "Change",
    meta: { className: "w-44 whitespace-normal break-words" },
    cell: ({ row }) => (
      <div className="flex flex-col items-start gap-1">
        <Badge variant="secondary">{formatLabel(row.original.action)}</Badge>
        <span className="text-xs">
          {auditEntityLabel(row.original.entity_type)}
          {row.original.entity_id ? (
            <span className="text-muted-foreground"> #{row.original.entity_id}</span>
          ) : null}
        </span>
      </div>
    ),
  },
  {
    id: "summary",
    header: "Summary",
    meta: { className: "whitespace-normal break-words" },
    cell: ({ row }) => (
      <span className="text-muted-foreground">{truncate(row.original.summary, 100)}</span>
    ),
  },
]

export function ActivityView() {
  const client = useOpsClient()
  const list = useListParams("activity", { pageSize: 50, sortable: ["created_at"] })
  const { page, pageSize, sorting, filters } = list
  const sortDir = sorting[0]?.desc === false ? "asc" : "desc"

  const activityQuery = useQuery({
    queryKey: [
      "ops-activity",
      { page, pageSize, sortDir, ...filters },
    ],
    queryFn: () =>
      client.audit.list({
        page,
        pageSize,
        ...filters,
        sortBy: "created_at",
        sortDir,
      }),
    placeholderData: keepPreviousData,
  })
  const data = activityQuery.data ?? null
  const loading = activityQuery.isLoading
  const refresh = () => activityQuery.refetch()

  useEffect(() => {
    if (activityQuery.isError) toast.error(formatApiError(activityQuery.error))
  }, [activityQuery.isError, activityQuery.error])

  const items = data?.items ?? []
  const selection = useRowSelection(items, list.rowsKey)
  return (
    <div className="flex flex-1 flex-col gap-6">
      <PageHero
        title="Activity"
        description="Who did what across ops, public forms, and future customer apps."
      />

      <ListToolbar
        list={list}
        listKey="activity"
        rows={items}
        total={data?.total ?? 0}
        stale={activityQuery.isPlaceholderData}
        placeholder="Search activity…"
        actions={
          <Button
            variant="outline"
            size="sm"
            onClick={() => void refresh()}
            disabled={loading}
            loading={loading}
            loadingText="Refresh"
          >
            <RefreshCw className="size-4" />
            Refresh
          </Button>
        }
      />

      <BulkBar
        count={selection.count}
        onExport={(format) =>
          void exportListRows({ list: "activity", filters: list.filters, format, rows: selection.selectedRows, scope: "selected", client })
        }
        onClear={selection.clear}
      />

      <div className="overflow-hidden rounded-lg border bg-card shadow-none">
        {loading && !data ? (
          <div className="flex h-32 items-center justify-center">
            <Loader2 className="size-5 animate-spin text-muted-foreground" />
          </div>
        ) : !data ? (
          <div className="flex h-32 items-center justify-center text-sm text-muted-foreground">Couldn&apos;t load activity.</div>
        ) : !data.items.length ? (
          <div className="flex h-32 flex-col items-center justify-center text-center">
            <History className="mb-2 size-5 text-muted-foreground" />
            <p className="text-sm font-medium text-foreground">{list.filtered ? "No activity matches these filters." : "No activity yet."}</p>
            {list.filtered ? null : (
              <p className="mt-1 text-xs text-muted-foreground">Ops edits and public submissions will appear here.</p>
            )}
          </div>
        ) : (
          <DataTable
            columns={[{ ...selection.selectColumn, meta: { className: "w-10" } }, ...columns]}
            // Fixed layout so long emails and summaries wrap; it only scrolls on phones.
            tableClassName="min-w-[40rem] table-fixed"
            data={data.items}
            sorting={sorting}
            onSortingChange={list.onSortingChange}
            getRowId={(row) => String(row.id)}
            rowClassName={(row) => cn(selection.selectedIds.has(row.id) && "bg-muted/50")}
          />
        )}
      </div>

      {data && data.total > 0 ? (
        <TablePagination
          page={data.page}
          totalPages={data.totalPages}
          total={data.total}
          onPageChange={list.setPage}
          pageSize={list.pageSize}
          onPageSizeChange={list.setPageSize}
        />
      ) : null}
    </div>
  )
}
