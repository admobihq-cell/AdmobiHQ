import { useInfiniteQuery } from "@tanstack/react-query"
import { TourTarget } from "@workspace/mobile-ui"
import { formatRelativeTime } from "@workspace/ops-contracts"
import { useRouter } from "expo-router"

import { ListRow } from "@/components/app/list-row"
import { pagedSource, RecordList } from "@/components/app/record-list"
import { SkeletonListRows } from "@/components/app/skeleton"
import { SearchBox } from "@/components/ui/search-box"
import { useOpsClient } from "@/lib/ops-client"
import { usePageHeader } from "@/lib/page-header"
import { useSearch } from "@/lib/use-search"

const plural = (n: number, one: string) => `${n} ${one}${n === 1 ? "" : "s"}`

/** Every advertiser account: who's on it and what it's running. */
export default function AdvertiserOrgsScreen() {
  usePageHeader("Advertisers")
  const router = useRouter()
  const client = useOpsClient()
  const search = useSearch()
  const query = useInfiniteQuery({
    queryKey: ["advertiser-orgs", "list", search.query],
    queryFn: ({ pageParam }) => client.advertiserOrgs.list({ page: pageParam, search: search.query || undefined }),
    initialPageParam: 1,
    getNextPageParam: (last) => (last.page < last.totalPages ? last.page + 1 : undefined),
  })
  return (
    <RecordList
      source={pagedSource(query)}
      skeleton={<SkeletonListRows lead="company" lines={2} end="time" />}
      header={
        <TourTarget id="advertisers-search">
          <SearchBox value={search.text} onChange={search.setText} placeholder="Search advertisers" />
        </TourTarget>
      }
      empty={
        search.query
          ? { icon: "search", title: "No matches", detail: "Try another part of the name." }
          : { icon: "users", title: "No advertisers yet", detail: "An account is made the first time an advertiser signs in." }
      }
      renderRow={(item) => (
        <ListRow
          title={item.name || "Unnamed advertiser"}
          subtitle={`${plural(item.memberCount, "member")} · ${plural(item.campaignCount, "campaign")}`}
          initials={item.name || "?"}
          company
          time={formatRelativeTime(item.createdAt)}
          onPress={() => router.push(`/(ops)/advertiser-orgs/${item.id}`)}
        />
      )}
    />
  )
}
