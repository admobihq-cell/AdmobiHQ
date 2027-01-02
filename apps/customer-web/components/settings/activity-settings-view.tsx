"use client"

import { useAuth } from "@clerk/nextjs"
import { keepPreviousData, useInfiniteQuery } from "@tanstack/react-query"
import { History, RefreshCw, Search } from "lucide-react"
import { useEffect, useState } from "react"

import {
  ADVERTISER_ACTIVITY_KINDS,
  ADVERTISER_ACTIVITY_SORTS,
  formatLabel,
  type AdvertiserActivityKind,
  type AdvertiserActivitySort,
} from "@workspace/ops-contracts"
import { ApiErrorBanner } from "@workspace/ui/components/api-error-banner"
import { Badge } from "@workspace/ui/components/badge"
import { Button } from "@workspace/ui/components/button"
import { Input } from "@workspace/ui/components/input"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@workspace/ui/components/select"
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@workspace/ui/components/table"

import { ActivityTableSkeleton } from "@/components/skeletons/activity-table-skeleton"
import { listOrgActivity } from "@/lib/org-client"

const KINDS = [{ value: "all", label: "All activity" }, ...ADVERTISER_ACTIVITY_KINDS]
const PERIODS = [
  { value: "all", label: "All time" },
  { value: "7d", label: "Last 7 days" },
  { value: "30d", label: "Last 30 days" },
  { value: "90d", label: "Last 90 days" },
]

function Choice({
  label,
  options,
  value,
  onChange,
}: {
  label: string
  options: readonly { value: string; label: string }[]
  value: string
  onChange: (value: string) => void
}) {
  return (
    <Select value={value} onValueChange={onChange}>
      <SelectTrigger size="sm" aria-label={label} className="w-40">
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        {options.map((o) => (
          <SelectItem key={o.value} value={o.value}>
            {o.label}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  )
}

function formatWhen(iso: string): string {
  return new Intl.DateTimeFormat("en", {
    dateStyle: "medium",
    timeStyle: "short",
  }).format(new Date(iso))
}

function Header({ action }: { action?: React.ReactNode }) {
  return (
    <div className="flex flex-wrap items-start justify-between gap-3">
      <div className="space-y-2">
        <h2 className="text-lg font-medium">Activity</h2>
        <p className="max-w-2xl text-sm text-muted-foreground">
          Campaign decisions, team changes, and edits in your organization.
        </p>
      </div>
      {action}
    </div>
  )
}

export function ActivitySettingsView() {
  const { getToken, isLoaded } = useAuth()

  const [search, setSearch] = useState("")
  const [q, setQ] = useState("")
  const [kind, setKind] = useState("all")
  const [period, setPeriod] = useState("all")
  const [sort, setSort] = useState<AdvertiserActivitySort>("newest")

  // Wait for a pause in typing before asking the server.
  useEffect(() => {
    const timer = setTimeout(() => setQ(search.trim()), 300)
    return () => clearTimeout(timer)
  }, [search])

  const filters = {
    q: q || undefined,
    kind: kind === "all" ? undefined : (kind as AdvertiserActivityKind),
    range: { range: period },
    sort,
  }
  const filtered = q !== "" || kind !== "all" || period !== "all"

  const query = useInfiniteQuery({
    queryKey: ["customer-org-activity", filters],
    queryFn: ({ pageParam }) => listOrgActivity(getToken, { ...filters, cursor: pageParam }),
    placeholderData: keepPreviousData,
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (last) => last.nextCursor ?? undefined,
    enabled: isLoaded,
    retry: false,
  })

  if (!isLoaded || query.isLoading) {
    return <ActivityTableSkeleton />
  }

  if (query.isError && !query.data && !filtered) {
    const status = (query.error as Error & { status?: number }).status
    return (
      <div className="flex flex-col gap-6">
        <Header />
        <div className="overflow-hidden rounded-lg border bg-card shadow-none">
          <div className="flex h-32 flex-col items-center justify-center px-6 text-center">
            <History className="mb-2 size-5 text-muted-foreground" />
            <p className="text-sm font-medium text-foreground">
              {status === 403
                ? "Activity is limited to admins and managers."
                : "Couldn't load activity."}
            </p>
            <p className="mt-1 text-xs text-muted-foreground">
              {status === 403
                ? "Ask an admin if you need access."
                : (query.error as Error).message}
            </p>
          </div>
        </div>
      </div>
    )
  }

  const items = query.data?.pages.flatMap((p) => p.items) ?? []

  return (
    <div className="flex flex-col gap-6">
      <Header
        action={
          <Button
            variant="outline"
            size="sm"
            disabled={query.isRefetching}
            loading={query.isRefetching}
            loadingText="Refresh"
            onClick={() => void query.refetch()}
          >
            <RefreshCw className="size-4" />
            Refresh
          </Button>
        }
      />

      <div className="flex flex-wrap items-center gap-2">
        <div className="relative w-full sm:w-64">
          <Search className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-muted-foreground" aria-hidden />
          <Input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            maxLength={100}
            placeholder="Campaign, person or action"
            aria-label="Search activity"
            className="h-8 pl-8"
          />
        </div>
        <Choice label="Kind of activity" options={KINDS} value={kind} onChange={setKind} />
        <Choice label="Period" options={PERIODS} value={period} onChange={setPeriod} />
        <Choice
          label="Order"
          options={ADVERTISER_ACTIVITY_SORTS}
          value={sort}
          onChange={(next) => setSort(next as AdvertiserActivitySort)}
        />
      </div>

      <div className="overflow-hidden rounded-lg border bg-card shadow-none">
        {items.length === 0 ? (
          <div className="flex h-32 flex-col items-center justify-center px-6 text-center">
            <History className="mb-2 size-5 text-muted-foreground" />
            <p className="text-sm font-medium text-foreground">{query.isError ? "Couldn't load activity." : filtered ? "Nothing matches." : "No activity yet."}</p>
            <p className="mt-1 text-xs text-muted-foreground">
              {filtered
                ? "Try other words, or another choice or period."
                : "It'll show up as your team creates campaigns and Admobi reviews them."}
            </p>
          </div>
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead className="w-44">When</TableHead>
                <TableHead>Activity</TableHead>
                <TableHead className="w-48">Actor</TableHead>
                <TableHead className="w-40">Type</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {items.map((item) => (
                <TableRow key={item.id}>
                  <TableCell className="whitespace-nowrap align-top text-muted-foreground">
                    {formatWhen(item.createdAt)}
                  </TableCell>
                  <TableCell className="align-top">
                    <div className="flex flex-col gap-0.5">
                      <span className="font-medium">{item.label}</span>
                      {item.detail ? (
                        <span className="max-w-md whitespace-normal break-words text-xs text-muted-foreground">
                          {item.detail}
                        </span>
                      ) : null}
                    </div>
                  </TableCell>
                  <TableCell className="align-top text-muted-foreground">
                    {item.actorLabel}
                  </TableCell>
                  <TableCell className="align-top">
                    <Badge variant="secondary">{formatLabel(item.entityType)}</Badge>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </div>

      {query.isError ? (
        <ApiErrorBanner message="We couldn't load the activity." onRetry={() => void query.refetch()} />
      ) : null}

      {query.hasNextPage ? (
        <Button
          variant="outline"
          className="self-start"
          disabled={query.isFetchingNextPage}
          loading={query.isFetchingNextPage}
          loadingText="Loading…"
          onClick={() => void query.fetchNextPage()}
        >
          Load more
        </Button>
      ) : null}
    </div>
  )
}
