import { useInfiniteQuery, useQuery } from "@tanstack/react-query"
import { Segmented, Text, type as typeScale, useUi } from "@workspace/mobile-ui"
import { formatDate, formatDateTime, type PlatformUserDto, type PlatformUserType, type TeamMemberDto } from "@workspace/ops-contracts"
import { useRouter } from "expo-router"
import { useState } from "react"

import { FilteredExportButton, ListExportButton } from "@/components/app/export-button"
import { FilterMenus, useSort, type SortChoice } from "@/components/app/filter-menus"
import { ListFilterBar } from "@/components/app/list-filter-bar"
import { ListRow } from "@/components/app/list-row"
import { RecordList } from "@/components/app/record-list"
import { SkeletonListRows } from "@/components/app/skeleton"
import { SearchBox } from "@/components/ui/search-box"
import type { ExportColumn } from "@/lib/export-list"
import { useOpsClient } from "@/lib/ops-client"
import { usePageHeader } from "@/lib/page-header"
import { useListView } from "@/lib/use-list-view"
import { useSelection } from "@/lib/use-selection"
import { userStatus } from "@/lib/user-status"

type Segment = PlatformUserType | "admins"

const PAGE_SIZE = 25

const ROLES = [
  { key: "admin", label: "Admins" },
  { key: "member", label: "Members" },
]

const SORTS = [
  // As the API lists them when no order is asked for.
  { label: "Default" },
  { label: "Newest first", sortBy: "createdAt", sortDir: "desc" },
  { label: "Oldest first", sortBy: "createdAt", sortDir: "asc" },
  { label: "Email, A to Z", sortBy: "email", sortDir: "asc" },
  { label: "Phone number", sortBy: "phone", sortDir: "asc" },
] as const satisfies readonly SortChoice<"email" | "phone" | "createdAt">[]

const STAFF_COLUMNS: ExportColumn<TeamMemberDto>[] = [
  { header: "Email", value: (m) => m.email },
  { header: "Role", value: (m) => m.role },
  { header: "Joined", value: (m) => formatDateTime(m.joinedAt) },
]

const SHOWN: Record<PlatformUserType, { type: PlatformUserType }> = { customers: { type: "customers" }, drivers: { type: "drivers" } }

/**
 * Everyone with an account, as on the ops console's Users page: drivers and customers from the
 * identity provider (searched and paged by the API), and ops staff from the team list. Admins only;
 * the shell keeps everyone else out.
 */
export default function UsersScreen() {
  usePageHeader("Users")
  const ui = useUi()
  const client = useOpsClient()
  const router = useRouter()
  const [segment, setSegment] = useState<Segment>("customers")
  const staff = segment === "admins"
  // One each, so words typed in one part, or its default view, never filter another.
  const lists = {
    customers: useListView("users", { fixed: SHOWN.customers, enabled: segment === "customers" }),
    drivers: useListView("users", { fixed: SHOWN.drivers, enabled: segment === "drivers" }),
    // Staff are a different list, with no saved views. This only holds the search.
    admins: useListView("users", { enabled: false }),
  }
  const list = lists[segment]
  const { search } = list
  const words = list.filters.search ?? ""
  const [role, setRole] = useState<string | null>(null)
  const order = useSort<"email" | "phone" | "createdAt">(SORTS)
  const selection = useSelection<string>(`${segment}:${words}:${role}:${order.sortBy}:${order.sortDir}:${list.rowsKey}`)

  const platform = useInfiniteQuery({
    queryKey: ["ops-users", segment, words, order.sortBy, order.sortDir] as const,
    queryFn: ({ pageParam }) => client.users.list({ type: segment as PlatformUserType, query: words || undefined, limit: PAGE_SIZE, offset: pageParam, sortBy: order.sortBy, sortDir: order.sortDir }),
    initialPageParam: 0,
    getNextPageParam: (last, pages) => (last.hasMore ? pages.length * PAGE_SIZE : undefined),
    enabled: !staff,
  })
  const team = useQuery({ queryKey: ["team"], queryFn: () => client.team.list(), enabled: staff })

  const needle = words.toLowerCase()
  const members = (team.data?.members ?? [])
    .filter((m) => !role || m.role === role)
    .filter((m) => !needle || m.email.toLowerCase().includes(needle) || (m.roleName ?? "").toLowerCase().includes(needle))
    .map((m) => ({ ...m, id: m.userId }))
  const users = platform.data?.pages.flatMap((page) => page.users) ?? []
  const items: ((TeamMemberDto & { id: string }) | PlatformUserDto)[] = staff ? members : users
  const total = staff ? items.length : platform.data?.pages[0]?.total
  const active = staff ? team : platform

  const exportButton = staff ? (
    <ListExportButton entity="admin" title="Admins" columns={STAFF_COLUMNS} rows={members} selectedIds={selection.ids} />
  ) : (
    <FilteredExportButton list={list} listKey="users" rows={users} total={platform.data?.pages[0]?.total} selectedIds={selection.ids} />
  )
  return (
    <RecordList
      selection={selection}
      picked={exportButton}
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
          <SearchBox value={search.text} onChange={search.setText} placeholder={staff ? "Search email or role" : "Search name, email or phone"}>
            {selection.active ? null : exportButton}
          </SearchBox>
          {staff ? <FilterMenus menus={[{ label: "Access", options: ROLES.map(({ key, label }) => ({ value: key, label })), value: role, onChange: setRole }]} /> : <ListFilterBar list={list}>{order.chip}</ListFilterBar>}
        </>
      }
      empty={words || (staff && role) ? { icon: "search", title: "No one matches", detail: "Try another part of the name or email." } : { icon: "users", title: "No accounts yet" }}
      footer={
        total !== undefined && items.length > 0 ? (
          <Text style={{ ...typeScale.meta, color: ui.muted, textAlign: "center", paddingTop: 12 }}>
            Showing {items.length} of {total}
          </Text>
        ) : undefined
      }
      renderRow={(item, selecting) =>
        "userId" in item ? (
          <ListRow
            title={item.email}
            subtitle={item.roleName ?? (item.role === "admin" ? "Can open everything" : "No role yet")}
            meta={`Joined ${formatDate(item.joinedAt)}`}
            initials={item.email}
            statusLabel={item.role === "admin" ? "Admin" : "Member"}
            onPress={selecting ? () => selection.toggle(item.id) : undefined}
            onLongPress={() => selection.toggle(item.id)}
          />
        ) : (
          <ListRow
            title={item.name || item.email || "Unnamed"}
            subtitle={[item.company, item.email, item.phone].filter(Boolean).join(" · ") || "No contact details"}
            meta={`Joined ${formatDate(item.createdAt)}`}
            initials={item.name || item.email || "?"}
            statusLabel={userStatus(item).label}
            statusVariant={userStatus(item).variant}
            onPress={() => (selecting ? selection.toggle(item.id) : router.push(`/(ops)/users/${segment}/${item.id}` as never))}
            onLongPress={() => selection.toggle(item.id)}
          />
        )
      }
    />
  )
}
