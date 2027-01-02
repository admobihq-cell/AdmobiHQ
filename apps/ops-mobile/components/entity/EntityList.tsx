import { useInfiniteQuery, useQueryClient } from "@tanstack/react-query"
import { Button, EDGE, IconButton, Text, TourTarget, type as typeScale, useUi } from "@workspace/mobile-ui"
import { formatRelativeTime, type FormFieldOption, type ListFilters, type OpsListKey, type PaginatedResponse } from "@workspace/ops-contracts"
import * as Haptics from "expo-haptics"
import { useRouter } from "expo-router"
import { useState, type ReactNode } from "react"
import { Platform, View } from "react-native"
import { useSafeAreaInsets } from "react-native-safe-area-context"

import { FilteredExportButton } from "@/components/app/export-button"
import { FilterChips, type FilterChipOption } from "@/components/app/filter-chips"
import { ListFilterBar } from "@/components/app/list-filter-bar"
import { ListRow } from "@/components/app/list-row"
import { pagedSource, RecordList } from "@/components/app/record-list"
import { SkeletonListRows } from "@/components/app/skeleton"
import type { StatusChipVariant } from "@/components/app/status-chip"
import { ApiErrorBanner } from "@/components/ui/api-error-banner"
import { ConfirmDialog } from "@/components/ui/confirm-dialog"
import { SearchBox } from "@/components/ui/search-box"
import type { EntityKey } from "@/lib/entity-form-config"
import { formatOpsError } from "@/lib/format-error"
import { API_URL } from "@/lib/ops-client"
import { usePageHeader } from "@/lib/page-header"
import { entityKeys } from "@/lib/query-keys"
import { sentence } from "@/lib/sentence"
import { useListView } from "@/lib/use-list-view"
import { useSelection } from "@/lib/use-selection"

const ENTITY_LISTS = {
  leads: "leads",
  fleet: "fleet",
  drivers: "drivers",
  waitlist: "waitlist",
  mediaKit: "media_kit",
} as const satisfies Record<EntityKey, OpsListKey>

type EntityListProps<T extends { id: number }> = {
  entity: EntityKey
  title: string
  loadPage: (
    page: number,
    filters: ListFilters
  ) => Promise<PaginatedResponse<T>>
  /** Required unless `renderRow` is provided. */
  getTitle?: (item: T) => string
  getSubtitle?: (item: T) => string
  getInitials?: (item: T) => string
  getStatus?: (item: T) => string | null | undefined
  getStatusVariant?: (item: T) => StatusChipVariant
  renderRow?: (
    item: T,
    ctx: { onPress: () => void; onLongPress?: () => void }
  ) => ReactNode
  /** The list's statuses, as chips. Its other filters get menus by themselves. */
  filterOptions?: FilterChipOption[]
  detailHref: (id: number) => string
  addHref?: string
  /** Enables long-list triage: long-press a row to select it and start a bulk status change. Requires both props together. */
  statusOptions?: FormFieldOption[]
  onBulkStatusChange?: (ids: number[], status: string) => Promise<unknown>
  /** Enables bulk delete from the same long-press selection UI. Independent of statusOptions/onBulkStatusChange — either or both may be provided. */
  onBulkDelete?: (ids: number[]) => Promise<unknown>
}

/** Search, filter, add, export and bulk-edit one kind of record. */
export function EntityList<T extends { id: number; created_at?: string }>({
  entity,
  title,
  loadPage,
  getTitle,
  getSubtitle,
  getInitials,
  getStatus,
  getStatusVariant,
  renderRow,
  filterOptions,
  detailHref,
  addHref,
  statusOptions,
  onBulkStatusChange,
  onBulkDelete,
}: EntityListProps<T>) {
  usePageHeader(title)
  const ui = useUi()
  const insets = useSafeAreaInsets()
  const router = useRouter()
  const queryClient = useQueryClient()
  const list = useListView(ENTITY_LISTS[entity])
  const { search } = list
  const selection = useSelection(list.rowsKey)
  const [busy, setBusy] = useState(false)
  const [bulkError, setBulkError] = useState<string | null>(null)
  const [confirmingDelete, setConfirmingDelete] = useState(false)
  const canSetStatus = Boolean(statusOptions?.length && onBulkStatusChange)
  const canSelect = canSetStatus || Boolean(onBulkDelete)

  const queryKey = entityKeys.list(entity, list.filters)
  const query = useInfiniteQuery({
    queryKey,
    queryFn: ({ pageParam }) => loadPage(pageParam, list.filters),
    initialPageParam: 1,
    getNextPageParam: (last) => (last.page < last.totalPages ? last.page + 1 : undefined),
  })
  const source = pagedSource(query)

  async function applyToSelected(change: (ids: number[]) => Promise<unknown>) {
    if (busy || selection.ids.size === 0) return
    setBusy(true)
    setBulkError(null)
    try {
      await change([...selection.ids])
      if (Platform.OS !== "web") void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success)
      selection.clear()
    } catch (err) {
      setBulkError(formatOpsError(err, API_URL))
    } finally {
      // Some may have gone through before one failed, so refresh either way.
      void queryClient.invalidateQueries({ queryKey: entityKeys.all(entity) })
      setConfirmingDelete(false)
      setBusy(false)
    }
  }

  const exportButton = (
    // The rows are this list's own; `T` only loses the link to its key.
    <FilteredExportButton list={list} listKey={ENTITY_LISTS[entity]} rows={source.items as never[]} total={query.data?.pages[0]?.total} selectedIds={selection.ids} />
  )

  return (
    <View style={{ flex: 1 }}>
      <RecordList
        source={{
          ...source,
          // Pulling down goes back to the first page rather than asking again for every page loaded so far.
          refetch: () => void queryClient.resetQueries({ queryKey, exact: true }),
        }}
        selection={canSelect ? selection : undefined}
        skeleton={<SkeletonListRows lead={entity === "leads" || entity === "fleet" ? "company" : "person"} lines={renderRow ? 3 : 2} end={getStatus || renderRow ? "status" : "none"} />}
        header={
          <>
            <TourTarget id={`${entity}-tools`}>
              <SearchBox value={search.text} onChange={search.setText}>
                {selection.active ? null : exportButton}
                {addHref && !selection.active ? (
                  <IconButton icon="plus" label={`Add to ${title.toLowerCase()}`} tone="ink" size={44} onPress={() => router.push(addHref as never)} />
                ) : null}
              </SearchBox>
            </TourTarget>
            <ListFilterBar
              list={list}
              lead={
                filterOptions?.length
                  ? {
                      label: "Status",
                      options: filterOptions.map((option) => ({ value: option.key, label: sentence(option.label) })),
                      value: list.filters.status ?? null,
                      onChange: (status) => list.change({ status }),
                    }
                  : undefined
              }
              chips={filterOptions?.length ? { status: filterOptions.map((option) => option.key) } : undefined}
            />
            {bulkError ? <ApiErrorBanner message={bulkError} onDismiss={() => setBulkError(null)} /> : null}
          </>
        }
        empty={
          list.filtered
            ? { icon: "search", title: "No matches", detail: "Try other words, or clear the filters." }
            : { icon: "inbox", title: `No ${title.toLowerCase()} yet`, detail: "New ones show up here." }
        }
        renderRow={(item, selecting) => {
          const onPress = () => (selecting ? selection.toggle(item.id) : router.push(detailHref(item.id) as never))
          const onLongPress = canSelect ? () => selection.toggle(item.id) : undefined
          if (renderRow) return renderRow(item, { onPress, onLongPress })
          const name = getTitle?.(item) ?? String(item.id)
          return (
            <ListRow
              title={name}
              subtitle={getSubtitle?.(item)}
              initials={getInitials?.(item) ?? name}
              statusLabel={getStatus?.(item) ?? undefined}
              statusVariant={getStatusVariant?.(item) ?? "muted"}
              time={item.created_at ? formatRelativeTime(item.created_at) : undefined}
              onPress={onPress}
              onLongPress={onLongPress}
              showChevron={!selecting}
            />
          )
        }}
      />
      {selection.active ? (
        <View style={{ borderTopWidth: 1, borderTopColor: ui.border, backgroundColor: ui.ground, paddingHorizontal: EDGE, paddingTop: 10, paddingBottom: Math.max(insets.bottom, 12), gap: 10 }}>
          <View style={{ flexDirection: "row", alignItems: "center", flexWrap: "wrap", gap: 8 }}>
            <Text style={{ ...typeScale.row, flexGrow: 1 }}>{selection.ids.size} selected</Text>
            {exportButton}
            {onBulkDelete ? <Button size="medium" kind="danger" label="Delete" loading={busy} onPress={() => setConfirmingDelete(true)} /> : null}
            <Button size="medium" kind="text" label="Cancel" onPress={selection.clear} />
          </View>
          {canSetStatus ? (
            <>
              <Text style={{ ...typeScale.meta, color: ui.muted }}>Change status to</Text>
              <FilterChips
                options={statusOptions!.map((option) => ({ key: option.value, label: option.label }))}
                selected={null}
                showAll={false}
                embedded
                onSelect={(key) => {
                  if (key) void applyToSelected((ids) => onBulkStatusChange!(ids, key))
                }}
              />
            </>
          ) : null}
        </View>
      ) : null}
      <ConfirmDialog
        sends
        visible={confirmingDelete}
        title={`Delete ${selection.ids.size} ${selection.ids.size === 1 ? "record" : "records"}?`}
        message="They're removed for everyone. This can't be undone."
        confirmLabel={busy ? "Deleting…" : "Delete"}
        destructive
        onConfirm={() => void applyToSelected(onBulkDelete!)}
        onCancel={() => {
          if (!busy) setConfirmingDelete(false)
        }}
      />
    </View>
  )
}
