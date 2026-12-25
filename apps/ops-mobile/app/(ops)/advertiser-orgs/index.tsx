import { useInfiniteQuery } from "@tanstack/react-query"
import { TourTarget } from "@workspace/mobile-ui"
import { formatDateTime, formatRelativeTime, type OpsAdvertiserOrgListItemDto } from "@workspace/ops-contracts"
import { useRouter } from "expo-router"

import { ListExportButton } from "@/components/app/export-button"
import { ListRow } from "@/components/app/list-row"
import { pagedSource, RecordList } from "@/components/app/record-list"
import { SkeletonListRows } from "@/components/app/skeleton"
import { SearchBox } from "@/components/ui/search-box"
import type { ExportColumn } from "@/lib/export-list"
import { useOpsClient } from "@/lib/ops-client"
import { usePageHeader } from "@/lib/page-header"
import { useSearch } from "@/lib/use-search"

const plural = (n: number, one: string) => `${n} ${one}${n === 1 ? "" : "s"}`

const EXPORT_COLUMNS: ExportColumn<OpsAdvertiserOrgListItemDto>[] = [
  { header: "Name", value: (r) => r.name },
  { header: "Members", value: (r) => r.memberCount },
  { header: "Campaigns", value: (r) => r.campaignCount },
  { header: "Live campaigns", value: (r) => r.liveCampaignCount },
  { header: "Wallet (KES)", value: (r) => r.walletBalanceKes },
  { header: "Billing email", value: (r) => r.billingEmail },
  { header: "KRA PIN on file", value: (r) => (r.hasTaxPin ? "Yes" : "No") },
  { header: "Last activity", value: (r) => (r.lastActivityAt ? formatDateTime(r.lastActivityAt) : "") },
  { header: "Created", value: (r) => formatDateTime(r.createdAt) },
]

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
  const source = pagedSource(query)
  return (
    <RecordList
      source={source}
      skeleton={<SkeletonListRows lead="company" lines={2} end="time" />}
      header={
        <TourTarget id="advertisers-search">
          <SearchBox value={search.text} onChange={search.setText} placeholder="Search advertisers">
            <ListExportButton entity="campaigns" title="Advertisers" columns={EXPORT_COLUMNS} rows={source.items} />
          </SearchBox>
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
