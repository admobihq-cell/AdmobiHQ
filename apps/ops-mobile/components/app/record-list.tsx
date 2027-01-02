import type { InfiniteData, UseInfiniteQueryResult } from "@tanstack/react-query"
import { EDGE, EmptyState, Icon, IconButton, LoadError, RevealContext, Text, radii, type as typeScale, useUi, type IconName, usePull } from "@workspace/mobile-ui"
import { useCallback, useRef, type ReactElement, type ReactNode } from "react"
import { ActivityIndicator, FlatList, Pressable, RefreshControl, View } from "react-native"

import { SkeletonListRows } from "@/components/app/skeleton"
import { formatOpsError } from "@/lib/format-error"
import { API_URL } from "@/lib/ops-client"
import { useResolvedTheme } from "@/lib/theme"
import type { Selection } from "@/lib/use-selection"

type ListSource<T> = {
  items: T[]
  loading: boolean
  refreshing: boolean
  error: unknown
  refetch: () => void
  /** Absent when everything is already here. */
  more?: () => void
  loadingMore?: boolean
}

/** A paged query as `RecordList` reads it. */
export function pagedSource<P extends { items: unknown[] }>(query: UseInfiniteQueryResult<InfiniteData<P>>): ListSource<P["items"][number]> {
  return {
    items: query.data?.pages.flatMap((page) => page.items) ?? [],
    loading: query.isLoading,
    refreshing: query.isRefetching && !query.isFetchingNextPage,
    error: query.error,
    refetch: () => void query.refetch(),
    more: query.hasNextPage && !query.isFetchingNextPage ? () => void query.fetchNextPage() : undefined,
    loadingMore: query.isFetchingNextPage,
  }
}

/** Above a list while rows are selected: how many, what can be done with them, and the way out. */
export function PickedBar({ count, onClear, children }: { count: number; onClear: () => void; children: ReactNode }) {
  return (
    <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
      <IconButton icon="x" label="Clear selection" size={44} onPress={onClear} />
      <Text style={{ ...typeScale.row, flex: 1 }} accessibilityLiveRegion="polite">
        {count} selected
      </Text>
      {children}
    </View>
  )
}

/** A row with a checkbox in front of it while any row is selected. */
export function SelectableRow<Id extends string | number>({ id, selection, children }: { id: Id; selection?: Selection<Id>; children: ReactNode }) {
  const ui = useUi()
  if (!selection?.active) return children
  const checked = selection.ids.has(id)
  return (
    <View style={{ flexDirection: "row", alignItems: "center" }}>
      <Pressable
        onPress={() => selection.toggle(id)}
        accessibilityRole="checkbox"
        accessibilityState={{ checked }}
        accessibilityLabel={checked ? "Take this one out" : "Select this one"}
        style={{ width: 44, minHeight: 44, alignItems: "center", justifyContent: "center", marginRight: -8 }}
      >
        <Icon name={checked ? "check-square" : "square"} size={20} color={checked ? ui.text : ui.faint} />
      </Pressable>
      <View style={{ flex: 1, minWidth: 0 }}>{children}</View>
    </View>
  )
}

/**
 * The long list behind every section: one bordered card that scrolls with its search and filters,
 * loads more as you reach the end, and turns into checkboxes while rows are selected.
 */
export function RecordList<T extends { id: number | string }>({
  source,
  header,
  renderRow,
  selection,
  picked,
  skeleton,
  empty,
  footer,
  inset = 62,
}: {
  source: ListSource<T>
  header?: ReactElement
  renderRow: (item: T, selecting: boolean) => ReactNode
  selection?: Selection<T["id"]>
  /** What can be done with the selected rows, kept in view above the list. Leave it out when the screen has its own bar. */
  picked?: ReactNode
  skeleton?: ReactElement
  empty: { icon: IconName; title: string; detail?: string }
  footer?: ReactElement
  /** Where the line between rows starts: under the words, so 14 when rows have nothing before them. */
  inset?: number
}) {
  const ui = useUi()
  const theme = useResolvedTheme()
  const { items, loading, refreshing, error, refetch, more, loadingMore } = source
  const pull = usePull(refreshing, refetch)
  const selecting = selection?.active ?? false
  const waiting = loading && items.length === 0
  const list = useRef<FlatList<T>>(null)
  // The tour only points at what's in the header, so bringing it into view means going to the top.
  const reveal = useCallback(() => list.current?.scrollToOffset({ offset: 0, animated: false }), [])
  return (
    <RevealContext.Provider value={reveal}>
      {selecting && picked ? (
        <View style={{ paddingHorizontal: EDGE, paddingVertical: 8 }}>
          <PickedBar count={selection!.ids.size} onClear={selection!.clear}>
            {picked}
          </PickedBar>
        </View>
      ) : null}
      <FlatList
        ref={list}
        style={{ flex: 1, backgroundColor: ui.ground }}
        data={waiting ? [] : items}
        extraData={`${theme}:${selecting}:${selection?.ids.size ?? 0}`}
        keyExtractor={(item) => String(item.id)}
        contentContainerStyle={{ paddingBottom: 28, flexGrow: 1 }}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
        refreshControl={<RefreshControl {...pull} tintColor={ui.muted} colors={[ui.text]} />}
        onEndReached={more}
        onEndReachedThreshold={0.4}
        ListHeaderComponent={
          <View style={{ paddingHorizontal: EDGE, paddingTop: 12, paddingBottom: 12, gap: 12 }}>
            {header}
            {error ? <LoadError message={formatOpsError(error, API_URL)} onRetry={refetch} saved={items.length > 0} /> : null}
          </View>
        }
        ListEmptyComponent={
          waiting ? (
            <View style={{ marginHorizontal: EDGE, borderWidth: 1, borderColor: ui.border, borderRadius: radii.card, backgroundColor: ui.card, overflow: "hidden" }}>
              {skeleton ?? <SkeletonListRows />}
            </View>
          ) : error ? null : (
            <EmptyState {...empty} />
          )
        }
        ListFooterComponent={
          <>
            {loadingMore ? <ActivityIndicator color={ui.muted} style={{ paddingVertical: 16 }} /> : null}
            {footer}
          </>
        }
        renderItem={({ item, index }) => {
          const first = index === 0
          const last = index === items.length - 1
          const row = renderRow(item, selecting)
          return (
            <View
              style={{
                marginHorizontal: EDGE,
                backgroundColor: ui.card,
                borderColor: ui.border,
                borderLeftWidth: 1,
                borderRightWidth: 1,
                borderTopWidth: first ? 1 : 0,
                borderBottomWidth: last ? 1 : 0,
                borderTopLeftRadius: first ? radii.card : 0,
                borderTopRightRadius: first ? radii.card : 0,
                borderBottomLeftRadius: last ? radii.card : 0,
                borderBottomRightRadius: last ? radii.card : 0,
                overflow: "hidden",
              }}
            >
              {first ? null : <View style={{ height: 1, marginLeft: inset, backgroundColor: ui.hairline }} />}
              <SelectableRow<T["id"]> id={item.id} selection={selection}>
                {row}
              </SelectableRow>
            </View>
          )
        }}
      />
    </RevealContext.Provider>
  )
}
