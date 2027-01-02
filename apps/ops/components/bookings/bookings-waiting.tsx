"use client"

import Link from "next/link"
import { useQuery } from "@tanstack/react-query"

import { BOOKING_STAGE_LABELS, formatKes, type BookingStage, type OpsBookingDto } from "@workspace/ops-contracts"
import { flightRange } from "@workspace/ops-contracts/campaign-flight"
import { formatApiError } from "@workspace/ops-api-client"
import { ApiErrorBanner } from "@workspace/ui/components/api-error-banner"
import { StatusPill, type StatusTone } from "@workspace/ui/components/dashboard/status-pill"
import { Skeleton } from "@workspace/ui/components/skeleton"
import { Money } from "@workspace/ui/components/private-amounts"
import { DataTable, type ColumnDef } from "@/components/ui/data-table"
import { formatDateTime } from "@/lib/format"
import { useOpsClient } from "@/lib/ops-client"

const TONE: Partial<Record<BookingStage, StatusTone>> = {
  awaiting_payment: "warning",
  hold_lapsed: "serious",
  needs_artwork: "warning",
  changes_requested: "serious",
}

export function BookingStagePill({ stage }: { stage: BookingStage }) {
  return <StatusPill tone={TONE[stage] ?? "neutral"}>{BOOKING_STAGE_LABELS[stage]}</StatusPill>
}

const columns: ColumnDef<OpsBookingDto, unknown>[] = [
  {
    id: "campaign",
    header: "Booking",
    cell: ({ row: { original: b } }) => (
      <Link href={`/campaigns/${b.id}`} className="block max-w-72 truncate font-medium hover:underline" title={b.campaignName}>
        {b.campaignName}
      </Link>
    ),
  },
  {
    id: "customer",
    header: "Customer",
    cell: ({ row: { original: b } }) => (
      <span className="block max-w-56">
        <span className="block truncate" title={b.company}>{b.company}</span>
        <span className="block truncate text-xs text-muted-foreground">{b.phone ?? b.email}</span>
      </span>
    ),
  },
  { id: "flight", header: "Dates", cell: ({ row }) => <span className="tabular-nums">{flightRange(row.original.startsOn, row.original.endsOn)}</span> },
  { id: "due", header: "To pay", cell: ({ row }) => <span className="tabular-nums"><Money>{row.original.dueKes ? formatKes(row.original.dueKes) : "Paid"}</Money></span> },
  { id: "hold", header: "Held until", cell: ({ row }) => <span className="tabular-nums">{row.original.holdUntil ? formatDateTime(row.original.holdUntil) : "—"}</span> },
  { id: "stage", header: "Status", cell: ({ row }) => <BookingStagePill stage={row.original.stage} /> },
]

/** Bookings ops made that wait on the customer, soonest deadline first. */
export function BookingsWaiting() {
  const client = useOpsClient()
  // Under the campaigns key, so live events refresh it.
  const { data, error, refetch } = useQuery({ queryKey: ["ops-campaigns", "bookings"], queryFn: () => client.bookings.list() })
  if (error && !data) return <ApiErrorBanner message={formatApiError(error)} onRetry={() => void refetch()} />
  if (!data) return <Skeleton className="h-64 w-full rounded-lg" />
  return (
    <div className="overflow-hidden rounded-lg border bg-card shadow-none">
      {data.items.length === 0 ? (
        <p className="px-4 py-10 text-center text-sm text-muted-foreground">
          Nothing is waiting. Bookings you make for customers show here until they pay and send artwork.
        </p>
      ) : (
        <DataTable columns={columns} data={data.items} getRowId={(row) => String(row.id)} />
      )}
    </div>
  )
}
