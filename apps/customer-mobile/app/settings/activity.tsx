import { useInfiniteQuery } from "@tanstack/react-query"
import { View } from "react-native"
import {
  Button,
  Card,
  Divided,
  EmptyState,
  LoadError,
  Row,
  Screen,
  SkeletonRows,
  Text,
  type,
  useUi,
  type IconName,
} from "@workspace/mobile-ui"
import type { AdvertiserActivityItemDto } from "@workspace/ops-contracts"

import { useTokenGetter } from "@/lib/auth/use-token-getter"
import { formatDayHeading, toDayIso } from "@/lib/campaign-calendar"
import { dayDiff } from "@/lib/notifications-data"
import { listOrgActivity } from "@/lib/org-client"
import { useOrg } from "@/lib/use-org"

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
  const query = useInfiniteQuery({
    queryKey: ["customer-org-activity"],
    queryFn: ({ pageParam }) => listOrgActivity(getToken, { cursor: pageParam, limit: 20 }),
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
      <Text style={{ ...type.body, color: ui.muted }}>Who did what in {org?.name || "your organization"}, newest first.</Text>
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
          <EmptyState icon="clock" title="Nothing yet" detail="Campaign decisions and team changes show up here." />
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
      {query.isError && query.data ? <LoadError message={query.error.message} onRetry={() => void query.refetch()} /> : null}
      {query.hasNextPage ? (
        <Button kind="secondary" label="Show older" loading={query.isFetchingNextPage} onPress={() => void query.fetchNextPage()} />
      ) : null}
    </Screen>
  )
}
