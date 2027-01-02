import { useInfiniteQuery } from "@tanstack/react-query"
import { Text, TourTarget, toneColors, useUi } from "@workspace/mobile-ui"
import { formatKes, formatRelativeTime } from "@workspace/ops-contracts"
import { useRouter } from "expo-router"

import { FilteredExportButton } from "@/components/app/export-button"
import { ListFilterBar } from "@/components/app/list-filter-bar"
import { ListRow } from "@/components/app/list-row"
import { pagedSource, RecordList } from "@/components/app/record-list"
import { SkeletonListRows } from "@/components/app/skeleton"
import { SearchBox } from "@/components/ui/search-box"
import { useOpsClient } from "@/lib/ops-client"
import { usePageHeader } from "@/lib/page-header"
import { useListView } from "@/lib/use-list-view"
import { useSelection } from "@/lib/use-selection"

const plural = (n: number, one: string) => `${n} ${one}${n === 1 ? "" : "s"}`

/** Every advertiser account: who's on it and what it's running. */
export default function AdvertiserOrgsScreen() {
  usePageHeader("Advertisers")
  const ui = useUi()
  const router = useRouter()
  const client = useOpsClient()
  const list = useListView("advertiser_orgs")
  const { search } = list
  const query = useInfiniteQuery({
    queryKey: ["advertiser-orgs", "list", list.filters],
    queryFn: ({ pageParam }) => client.advertiserOrgs.list({ page: pageParam, ...list.filters }),
    initialPageParam: 1,
    getNextPageParam: (last) => (last.page < last.totalPages ? last.page + 1 : undefined),
  })
  const source = pagedSource(query)
  const selection = useSelection(list.rowsKey)
  const exportButton = <FilteredExportButton list={list} listKey="advertiser_orgs" rows={source.items} total={query.data?.pages[0]?.total} selectedIds={selection.ids} />
  return (
    <RecordList
      source={source}
      selection={selection}
      picked={exportButton}
      skeleton={<SkeletonListRows lead="company" lines={2} end="time" />}
      header={
        <>
          <TourTarget id="advertisers-search">
            <SearchBox value={search.text} onChange={search.setText} placeholder="Search advertisers">
              {selection.active ? null : exportButton}
            </SearchBox>
          </TourTarget>
          <ListFilterBar list={list} />
        </>
      }
      empty={
        list.filters.search
          ? { icon: "search", title: "No matches", detail: "Try another part of the name." }
          : { icon: "users", title: "No advertisers yet", detail: "An account is made the first time an advertiser signs in." }
      }
      renderRow={(item, selecting) => {
        const missing = item.deletedAt ? [] : [item.billingEmail ? null : "No billing email", item.hasTaxPin ? null : "No KRA PIN"].filter(Boolean)
        return (
          <ListRow
            title={item.name || "Unnamed advertiser"}
            subtitle={item.billingEmail ?? item.ownerName ?? "No contact on file"}
            meta={
              <>
                {`${item.liveCampaignCount > 0 ? `${item.liveCampaignCount} live of ` : ""}${plural(item.campaignCount, "campaign")}`}
                {missing.length > 0 ? <Text style={{ color: toneColors(ui, "review").fg }}>{` · ${missing.join(", ")}`}</Text> : null}
              </>
            }
            metaLines={2}
            initials={item.name || "?"}
            company
            amount={formatKes(item.walletBalanceKes)}
            statusLabel={item.deletedAt ? "Deleted" : undefined}
            time={item.lastActivityAt ? `Active ${formatRelativeTime(item.lastActivityAt)}` : "No activity"}
            onPress={() => (selecting ? selection.toggle(item.id) : router.push(`/(ops)/advertiser-orgs/${item.id}`))}
            onLongPress={() => selection.toggle(item.id)}
            showChevron={false}
          />
        )
      }}
    />
  )
}
