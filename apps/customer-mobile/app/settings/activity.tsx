import { keepPreviousData, useInfiniteQuery } from "@tanstack/react-query"
import { useState } from "react"
import { View } from "react-native"
import {
  Button,
  Card,
  ChipScroll,
  Divided,
  EmptyState,
  LoadError,
  Row,
  Screen,
  SelectChip,
  SkeletonRows,
  Text,
  type,
  useUi,
  type IconName,
} from "@workspace/mobile-ui"
import {
  ADVERTISER_ACTIVITY_KINDS,
  ADVERTISER_ACTIVITY_SORTS,
  type AdvertiserActivityItemDto,
  type AdvertiserActivityKind,
  type AdvertiserActivitySort,
} from "@workspace/ops-contracts"

import { usePeriod } from "@/components/reports/use-period"
import { SearchField } from "@/components/ui/search-field"
import { useTokenGetter } from "@/lib/auth/use-token-getter"
import { formatDayHeading, toDayIso } from "@/lib/campaign-calendar"
import { dayDiff } from "@/lib/notifications-data"
import { listOrgActivity } from "@/lib/org-client"
import { useDebounced } from "@/lib/use-debounced"
import { useOrg } from "@/lib/use-org"

const KINDS = [{ value: "all" as const, label: "All" }, ...ADVERTISER_ACTIVITY_KINDS]

function iconFor(entity: string): IconName {
  if (entity.includes("campaign")) return "volume-2"
  if (entity.includes("member") || entity.includes("role") || entity.includes("invitation")) return "users"
  if (entity.includes("payment") || entity.includes("invoice") || entity.includes("wallet")) return "credit-card"
  if (entity.includes("creative") || entity.includes("media")) return "image"
  return "clock"
}

function dayTitle(iso: string): string {
  const diff = dayDiff(iso)
  return diff <= 0 ? "Today" : diff === 1 ? "Yesterday" : formatDayHeading(toDayIso(new Date(iso)))
}

const timeOf = (iso: string) => new Date(iso).toLocaleTimeString("en-KE", { hour: "numeric", minute: "2-digit" })

export default function ActivityScreen() {
  const ui = useUi()
  const getToken = useTokenGetter()
  const org = useOrg().data
  const [search, setSearch] = useState("")
  const [kind, setKind] = useState<AdvertiserActivityKind | "all">("all")
  const [sort, setSort] = useState<AdvertiserActivitySort>("newest")
  const period = usePeriod("all")
  const q = useDebounced(search.trim(), 300)
  const filters = { q: q || undefined, kind: kind === "all" ? undefined : kind, sort, range: period.range }
  const filtered = q !== "" || kind !== "all" || period.value !== "all"
  const query = useInfiniteQuery({
    queryKey: ["customer-org-activity", filters],
    queryFn: ({ pageParam }) => listOrgActivity(getToken, { ...filters, cursor: pageParam }),
    placeholderData: keepPreviousData,
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (last) => last.nextCursor ?? undefined,
    retry: false,
  })

  const days = new Map<string, AdvertiserActivityItemDto[]>()
  for (const item of query.data?.pages.flatMap((p) => p.items) ?? []) {
    const title = dayTitle(item.createdAt)
    days.set(title, [...(days.get(title) ?? []), item])
  }
  const denied = (query.error as (Error & { status?: number }) | null)?.status === 403

  return (
    <Screen refreshing={query.isRefetching && !query.isFetchingNextPage} onRefresh={() => void query.refetch()}>
      <Text style={{ ...type.body, color: ui.muted }}>Who did what in {org?.name || "your organization"}.</Text>
      {denied ? null : (
        <>
          <SearchField value={search} onChange={setSearch} placeholder="Campaign, person or action" label="Search activity" />
          <ChipScroll>
            <SelectChip title="Show" showTitle options={KINDS} value={kind} onChange={setKind} usual="all" />
            <SelectChip title="Period" options={period.options} value={period.value} onChange={period.select} usual="all" />
            <SelectChip title="Order" options={ADVERTISER_ACTIVITY_SORTS} value={sort} onChange={setSort} />
          </ChipScroll>
        </>
      )}
      {query.isPending ? (
        <Card flush>
          <SkeletonRows count={6} />
        </Card>
      ) : denied ? (
        <Card>
          <EmptyState icon="lock" title="No access to activity" detail="Ask your account owner if you need to see this." />
        </Card>
      ) : query.isError && !query.data ? (
        <LoadError message={query.error.message} onRetry={() => void query.refetch()} />
      ) : days.size === 0 ? (
        <Card>
          {filtered ? (
            <EmptyState icon="search" title="Nothing matches" detail="Try other words, or another choice or period." />
          ) : (
            <EmptyState icon="clock" title="Nothing yet" detail="Campaign decisions and team changes show up here." />
          )}
        </Card>
      ) : (
        [...days].map(([title, items]) => (
          <View key={title} style={{ gap: 8 }}>
            <Text style={{ ...type.label, color: ui.muted }} accessibilityRole="header">
              {title}
            </Text>
            <Card flush>
              <Divided inset={66}>
                {items.map((item) => (
                  <Row
                    key={item.id}
                    icon={iconFor(item.entityType ?? "")}
                    title={item.label}
                    detail={[item.actorLabel, timeOf(item.createdAt), item.detail].filter(Boolean).join(" · ")}
                  />
                ))}
              </Divided>
            </Card>
          </View>
        ))
      )}
      {query.isError && query.data ? <LoadError message={query.error.message} onRetry={() => void query.refetch()} saved={Boolean(query.data)} /> : null}
      {query.hasNextPage ? (
        <Button kind="secondary" label={sort === "oldest" ? "Show newer" : "Show older"} loading={query.isFetchingNextPage} onPress={() => void query.fetchNextPage()} />
      ) : null}
      {period.calendar}
    </Screen>
  )
}
