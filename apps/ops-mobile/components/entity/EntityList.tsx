import { useInfiniteQuery, useQueryClient } from "@tanstack/react-query"
import { Button, EDGE, IconButton, Text, TourTarget, type as typeScale, useUi } from "@workspace/mobile-ui"
import { formatRelativeTime, type DocumentExportRequest, type FormFieldOption, type PaginatedResponse } from "@workspace/ops-contracts"
import * as Haptics from "expo-haptics"
import { useRouter } from "expo-router"
import { useState, type ReactNode } from "react"
import { Platform, View } from "react-native"
import { useSafeAreaInsets } from "react-native-safe-area-context"

import { ListExportButton } from "@/components/app/export-button"
import { FilterChips, type FilterChipOption } from "@/components/app/filter-chips"
import { ListRow } from "@/components/app/list-row"
import { pagedSource, RecordList } from "@/components/app/record-list"
import { SkeletonListRows } from "@/components/app/skeleton"
import type { StatusChipVariant } from "@/components/app/status-chip"
import { ApiErrorBanner } from "@/components/ui/api-error-banner"
import { ConfirmDialog } from "@/components/ui/confirm-dialog"
import { SearchBox } from "@/components/ui/search-box"
import type { EntityKey } from "@/lib/entity-form-config"
import type { ExportColumn } from "@/lib/export-list"
import { formatOpsError } from "@/lib/format-error"
import { API_URL } from "@/lib/ops-client"
import { usePageHeader } from "@/lib/page-header"
import { entityKeys } from "@/lib/query-keys"
import { useSearch } from "@/lib/use-search"
import { useSelection } from "@/lib/use-selection"

type EntityListLoadOptions = {
  status?: string | null
  search?: string | null
}

type EntityListProps<T extends { id: number }> = {
  entity: EntityKey
  title: string
  loadPage: (
    page: number,
    options?: EntityListLoadOptions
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
  filterOptions?: FilterChipOption[]
  detailHref: (id: number) => string
  addHref?: string
  /** Enables long-list triage: long-press a row to select it and start a bulk status change. Requires both props together. */
  statusOptions?: FormFieldOption[]
  onBulkStatusChange?: (ids: number[], status: string) => Promise<unknown>
  /** Enables bulk delete from the same long-press selection UI. Independent of statusOptions/onBulkStatusChange — either or both may be provided. */
  onBulkDelete?: (ids: number[]) => Promise<unknown>
  /** Adds an Export button: CSV or PDF of the selected rows, or else every row loaded so far (at most 500, the PDF route's limit). */
  exports?: { entity: DocumentExportRequest["entity"]; columns: ExportColumn<T>[] }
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
  exports,
}: EntityListProps<T>) {
  usePageHeader(title)
  const ui = useUi()
  const insets = useSafeAreaInsets()
  const router = useRouter()
  const queryClient = useQueryClient()
  const search = useSearch()
  const [filter, setFilter] = useState<string | null>(null)
  const selection = useSelection(`${filter}:${search.query}`)
  const [busy, setBusy] = useState(false)
  const [bulkError, setBulkError] = useState<string | null>(null)
  const [confirmingDelete, setConfirmingDelete] = useState(false)
  const canSetStatus = Boolean(statusOptions?.length && onBulkStatusChange)
  const canSelect = canSetStatus || Boolean(onBulkDelete)

  const queryKey = entityKeys.list(entity, filter, search.query)
  const query = useInfiniteQuery({
    queryKey,
    queryFn: ({ pageParam }) => loadPage(pageParam, { status: filter ?? undefined, search: search.query || undefined }),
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

  const exportButton = exports ? <ListExportButton entity={exports.entity} title={title} columns={exports.columns} rows={source.items} selectedIds={selection.ids} /> : null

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
            {filterOptions?.length ? <FilterChips options={filterOptions} selected={filter} onSelect={setFilter} embedded /> : null}
            {bulkError ? <ApiErrorBanner message={bulkError} onDismiss={() => setBulkError(null)} /> : null}
          </>
        }
        empty={
          search.query || filter
            ? { icon: "search", title: "No matches", detail: "Try other words, or clear the filter." }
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
