import { useInfiniteQuery, useQuery } from "@tanstack/react-query"
import { Segmented, Text, type as typeScale, useUi } from "@workspace/mobile-ui"
import { formatDate, type PlatformUserDto, type PlatformUserType, type TeamMemberDto } from "@workspace/ops-contracts"
import { useState } from "react"

import { ListRow } from "@/components/app/list-row"
import { RecordList } from "@/components/app/record-list"
import { SkeletonListRows } from "@/components/app/skeleton"
import type { StatusChipVariant } from "@/components/app/status-chip"
import { SearchBox } from "@/components/ui/search-box"
import { useOpsClient } from "@/lib/ops-client"
import { usePageHeader } from "@/lib/page-header"
import { useSearch } from "@/lib/use-search"

type Segment = PlatformUserType | "admins"

const PAGE_SIZE = 25

const STATUS: Record<PlatformUserDto["status"], { label: string; variant: StatusChipVariant }> = {
  active: { label: "Active", variant: "success" },
  banned: { label: "Banned", variant: "attention" },
  locked: { label: "Locked", variant: "muted" },
}

/**
 * Everyone with an account, as on the ops console's Users page: drivers and customers from the
 * identity provider (searched and paged by the API), and ops staff from the team list. Admins only;
 * the shell keeps everyone else out.
 */
export default function UsersScreen() {
  usePageHeader("Users")
  const ui = useUi()
  const client = useOpsClient()
  const search = useSearch()
  const [segment, setSegment] = useState<Segment>("customers")
  const staff = segment === "admins"

  const platform = useInfiniteQuery({
    queryKey: ["ops-users", segment, search.query] as const,
    queryFn: ({ pageParam }) => client.users.list({ type: segment as PlatformUserType, query: search.query || undefined, limit: PAGE_SIZE, offset: pageParam }),
    initialPageParam: 0,
    getNextPageParam: (last, pages) => (last.hasMore ? pages.length * PAGE_SIZE : undefined),
    enabled: !staff,
  })
  const team = useQuery({ queryKey: ["team"], queryFn: () => client.team.list(), enabled: staff })

  const needle = search.query.toLowerCase()
  const items: ((TeamMemberDto & { id: string }) | PlatformUserDto)[] = staff
    ? (team.data?.members ?? [])
        .filter((m) => !needle || m.email.toLowerCase().includes(needle) || (m.roleName ?? "").toLowerCase().includes(needle))
        .map((m) => ({ ...m, id: m.userId }))
    : (platform.data?.pages.flatMap((page) => page.users) ?? [])
  const total = staff ? items.length : platform.data?.pages[0]?.total
  const active = staff ? team : platform

  return (
    <RecordList
      source={{
        items,
        loading: active.isLoading,
        refreshing: active.isRefetching && !platform.isFetchingNextPage,
        error: active.error,
        refetch: () => void active.refetch(),
        more: !staff && platform.hasNextPage && !platform.isFetchingNextPage ? () => void platform.fetchNextPage() : undefined,
        loadingMore: platform.isFetchingNextPage,
      }}
      skeleton={<SkeletonListRows />}
      header={
        <>
          <Segmented<Segment>
            fill
            value={segment}
            onChange={setSegment}
            options={[
              { value: "customers", label: "Advertisers" },
              { value: "drivers", label: "Drivers" },
              { value: "admins", label: "Staff" },
            ]}
          />
          <SearchBox value={search.text} onChange={search.setText} placeholder={staff ? "Search email or role" : "Search name, email or phone"} />
        </>
      }
      empty={search.query ? { icon: "search", title: "No one matches", detail: "Try another part of the name or email." } : { icon: "users", title: "No accounts yet" }}
      footer={
        total !== undefined && items.length > 0 ? (
          <Text style={{ ...typeScale.meta, color: ui.muted, textAlign: "center", paddingTop: 12 }}>
            Showing {items.length} of {total}
          </Text>
        ) : undefined
      }
      renderRow={(item) =>
        "userId" in item ? (
          <ListRow
            title={item.email}
            subtitle={item.roleName ?? (item.role === "admin" ? "Can open everything" : "No role yet")}
            meta={`Joined ${formatDate(item.joinedAt)}`}
            initials={item.email}
            statusLabel={item.role === "admin" ? "Admin" : "Member"}
          />
        ) : (
          <ListRow
            title={item.name || item.email || "Unnamed"}
            subtitle={[item.company, item.email, item.phone].filter(Boolean).join(" · ") || "No contact details"}
            meta={`Joined ${formatDate(item.createdAt)}`}
            initials={item.name || item.email || "?"}
            statusLabel={STATUS[item.status].label}
            statusVariant={STATUS[item.status].variant}
          />
        )
      }
    />
  )
}
