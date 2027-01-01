"use client"

import { useEffect } from "react"
import { keepPreviousData, useQuery, useQueryClient } from "@tanstack/react-query"
import Link from "next/link"
import { toast } from "sonner"
import type { DriverApplicationListItemDto, PaginatedResponse } from "@workspace/ops-contracts"
import { ApiErrorBanner } from "@workspace/ui/components/api-error-banner"
import { formatApiError } from "@workspace/ops-api-client"

import { cn } from "@workspace/ui/lib/utils"
import { StatusBadge } from "@/components/entity/status-badge"
import { DataTable, type ColumnDef } from "@/components/ui/data-table"
import { BulkReviewActions } from "@/components/review/bulk-review-actions"
import { PageHero } from "@/components/ui/page-hero"
import { ListToolbar } from "@/components/entity/list-toolbar"
import { BulkBar } from "@/components/ui/table-toolbar"
import { TablePagination } from "@/components/ui/table-pagination"
import { formatDateTime } from "@/lib/format"
import { exportListRows } from "@/lib/table-export"
import { useListParams } from "@/lib/use-list-params"
import { useRowSelection } from "@/lib/use-row-selection"
import { useOpsClient } from "@/lib/ops-client"
import { DRIVER_APPLICATIONS_PAGE } from "@/lib/entity-pages"

function ApplicationLink({
  id,
  className,
  children,
}: {
  id: number
  className: string
  children: React.ReactNode
}) {
  return (
    <Link href={`/driver-applications/${id}`} className={className}>
      {children}
    </Link>
  )
}

const columns: ColumnDef<DriverApplicationListItemDto, any>[] = [
  {
    id: "submitted",
    header: "Submitted",
    meta: { cellClassName: "p-0" },
    cell: ({ row }) => (
      <ApplicationLink id={row.original.id} className="block px-2 py-2 text-muted-foreground">
        {formatDateTime(row.original.submitted_at ?? row.original.created_at)}
      </ApplicationLink>
    ),
  },
  {
    id: "name",
    header: "Name",
    meta: { cellClassName: "p-0" },
    cell: ({ row }) => (
      <ApplicationLink id={row.original.id} className="block px-2 py-2 font-medium">
        {row.original.full_name ?? "—"}
      </ApplicationLink>
    ),
  },
  {
    id: "phone",
    header: "Phone",
    meta: { cellClassName: "p-0" },
    cell: ({ row }) => (
      <ApplicationLink id={row.original.id} className="block px-2 py-2">
        {row.original.phone ?? "—"}
      </ApplicationLink>
    ),
  },
  {
    id: "city",
    header: "City",
    meta: { cellClassName: "p-0" },
    cell: ({ row }) => (
      <ApplicationLink id={row.original.id} className="block px-2 py-2">
        {row.original.city ?? "—"}
      </ApplicationLink>
    ),
  },
  {
    id: "status",
    header: "Status",
    cell: ({ row }) => <StatusBadge status={row.original.status} />,
  },
]

export function DriverApplicationsView({
  initialData,
}: {
  initialData: PaginatedResponse<DriverApplicationListItemDto>
}) {
  const client = useOpsClient()
  const queryClient = useQueryClient()
  const list = useListParams("driver_applications")
  const { page, pageSize, filters } = list

  const applicationsQuery = useQuery({
    queryKey: ["ops-driver-applications", { page, pageSize, ...filters }],
    queryFn: () =>
      client.driverApplications.list({
        page,
        pageSize,
        ...filters,
      }),
    initialData: list.untouched ? initialData : undefined,
    placeholderData: keepPreviousData,
  })
  // Until an answer for these filters arrives there is nothing to show: never the unfiltered first page.
  const data = applicationsQuery.data ?? { ...initialData, items: [], total: 0 }
  const failed = applicationsQuery.isError && !applicationsQuery.data
  const loading = applicationsQuery.isLoading

  useEffect(() => {
    if (applicationsQuery.isError) toast.error(formatApiError(applicationsQuery.error))
  }, [applicationsQuery.isError, applicationsQuery.error])

  const selection = useRowSelection(data.items, list.rowsKey)

  const ids = () => selection.selectedRows.map((row) => row.id)

  return (
    <div className="flex flex-1 flex-col gap-6">
      {failed ? (
        <ApiErrorBanner message={formatApiError(applicationsQuery.error)} onRetry={() => void applicationsQuery.refetch()} />
      ) : null}
      <PageHero title={DRIVER_APPLICATIONS_PAGE.title} description={DRIVER_APPLICATIONS_PAGE.description} />

      <ListToolbar
        list={list}
        listKey="driver_applications"
        rows={data.items}
        total={data.total}
        stale={applicationsQuery.isPlaceholderData}
        placeholder="Search name, phone or city…"
      />

      <BulkBar
        count={selection.count}
        onExport={(format) =>
          void exportListRows({ list: "driver_applications", filters: list.filters, format, rows: selection.selectedRows, scope: "selected", client })
        }
        onClear={selection.clear}
      >
        <BulkReviewActions
          count={selection.count}
          noun={selection.count === 1 ? "application" : "applications"}
          onApprove={() => client.driverApplications.bulkReview({ ids: ids(), decision: "approved" })}
          onReject={(reason) =>
            client.driverApplications.bulkReview({ ids: ids(), decision: "rejected", reason })
          }
          onDone={() => {
            selection.clear()
            void queryClient.invalidateQueries({ queryKey: ["ops-driver-applications"] })
          }}
        />
      </BulkBar>

      <div className="overflow-hidden rounded-lg border bg-card shadow-none">
        {data.items.length === 0 ? (
          <div className="py-10 text-center text-muted-foreground">
            {loading ? "Loading…" : failed ? "Couldn't load applications." : list.filtered ? "No applications match these filters." : "No applications yet."}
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
          pageSize={list.pageSize}
          onPageSizeChange={list.setPageSize}
        />
      ) : null}
    </div>
  )
}
