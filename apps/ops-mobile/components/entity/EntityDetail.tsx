import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { Card, CardHeader, Divided, EmptyState, IconButton, Screen, Text, type as typeScale, useUi } from "@workspace/mobile-ui"
import { formatDate, formatDateTime, type FormFieldOption } from "@workspace/ops-contracts"
import * as Clipboard from "expo-clipboard"
import * as Haptics from "expo-haptics"
import { useLocalSearchParams, useRouter } from "expo-router"
import { useCallback, useState, type ReactNode } from "react"
import { Linking, Platform, View } from "react-native"

import { Avatar, initialsOf } from "@/components/app/header-actions"
import { CompanyTile } from "@/components/app/list-row"
import { SkeletonDetailRecord } from "@/components/app/skeleton"
import { StatusChip, type StatusChipVariant } from "@/components/app/status-chip"
import { StatusPicker } from "@/components/entity/StatusPicker"
import { ApiErrorBanner } from "@/components/ui/api-error-banner"
import { ConfirmDialog } from "@/components/ui/confirm-dialog"
import { getEntityFormConfig, type EntityKey } from "@/lib/entity-form-config"
import { formatOpsError } from "@/lib/format-error"
import { API_URL } from "@/lib/ops-client"
import { usePageHeader } from "@/lib/page-header"
import { entityKeys } from "@/lib/query-keys"
import { sentence } from "@/lib/sentence"

type DetailField = {
  label: string
  value: string | null | undefined
  copyable?: boolean
  callable?: boolean
}

export type DetailSection = {
  title: string
  fields: DetailField[]
}

/** A section titled exactly this is a line of small print rather than a card: timestamps aren't the record. */
const FOOTNOTE_SECTION_TITLE = "Metadata"

/** Round initials are for people, a square for companies. */
const COMPANIES: EntityKey[] = ["leads", "fleet"]

type EntityDetailProps<T> = {
  entity: EntityKey
  load: (id: number) => Promise<T>
  remove?: (id: number) => Promise<unknown>
  title: (item: T) => string
  chips?: (
    item: T
  ) => Array<{ label: string; variant?: "default" | "primary" | "muted" }>
  sections: (item: T) => DetailSection[]
  editHref?: (id: number) => string
  /** What this record leads to, under its name. */
  actions?: (item: T) => ReactNode
  statusOptions?: FormFieldOption[]
  onStatusChange?: (id: number, status: string) => Promise<T>
  getStatus?: (item: T) => string | null | undefined
  /** Same semantic color mapping used by the entity's list-row status chip, so status colors match between list and detail. */
  getStatusVariant?: (status: string | null | undefined) => StatusChipVariant
}

export function EntityDetail<T>({
  entity,
  load,
  remove,
  title,
  chips,
  sections,
  editHref,
  actions,
  statusOptions,
  onStatusChange,
  getStatus,
  getStatusVariant,
}: EntityDetailProps<T>) {
  const router = useRouter()
  const ui = useUi()
  const { id: rawId } = useLocalSearchParams<{ id: string }>()
  const id = Number.parseInt(rawId ?? "", 10)
  const validId = Number.isFinite(id) && id > 0
  const queryClient = useQueryClient()
  const [dismissedError, setDismissedError] = useState<string | null>(null)
  const [copied, setCopied] = useState<string | null>(null)
  const [confirmDeleteVisible, setConfirmDeleteVisible] = useState(false)

  const itemQuery = useQuery({
    queryKey: entityKeys.detail(entity, id),
    queryFn: () => load(id),
    enabled: validId,
  })
  const item = itemQuery.data ?? null
  const loading = validId ? itemQuery.isPending : false
  usePageHeader(getEntityFormConfig(entity)?.singular ?? "Details")

  const statusMutation = useMutation({
    mutationFn: (status: string) => {
      if (!onStatusChange) throw new Error("onStatusChange not configured")
      return onStatusChange(id, status)
    },
    onSuccess: (updated) => {
      queryClient.setQueryData(entityKeys.detail(entity, id), updated)
      void queryClient.invalidateQueries({ queryKey: entityKeys.all(entity) })
    },
  })

  const deleteMutation = useMutation({
    mutationFn: () => {
      if (!remove) throw new Error("remove not configured")
      return remove(id)
    },
    onSuccess: () => {
      queryClient.removeQueries({ queryKey: entityKeys.detail(entity, id) })
      void queryClient.invalidateQueries({ queryKey: entityKeys.all(entity) })
      if (Platform.OS !== "web") {
        void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success)
      }
      router.back()
    },
  })

  const error = validId
    ? itemQuery.error
      ? formatOpsError(itemQuery.error, API_URL)
      : deleteMutation.error
        ? formatOpsError(deleteMutation.error, API_URL)
        : statusMutation.error
          ? formatOpsError(statusMutation.error, API_URL)
          : null
    : "Invalid record id"
  const activeError = error && error !== dismissedError ? error : null

  const handleRetry = () => {
    setDismissedError(null)
    void itemQuery.refetch()
  }

  const handleDelete = useCallback(() => {
    if (!remove || !item) return
    setConfirmDeleteVisible(true)
  }, [remove, item])

  const handleCopy = async (value: string) => {
    await Clipboard.setStringAsync(value)
    setCopied(value)
    if (Platform.OS !== "web") {
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success)
    }
  }

  const handleCall = (value: string) => {
    void Linking.openURL(`tel:${value}`)
  }

  if (loading && !item) return <SkeletonDetailRecord actions={(editHref ? 1 : 0) + (remove ? 1 : 0)} />

  const name = item ? title(item) : ""
  const detailSections = item ? sections(item) : []
  const footnote = detailSections
    .find((section) => section.title === FOOTNOTE_SECTION_TITLE)
    ?.fields.filter((field) => field.value)
    .map((field) => `${field.label} ${field.value}`)
    .join("  ·  ")

  return (
    <>
      <Screen refreshing={itemQuery.isRefetching} onRefresh={handleRetry}>
        {activeError ? <ApiErrorBanner message={activeError} onRetry={handleRetry} onDismiss={() => setDismissedError(activeError)} /> : null}
        {!item ? (
          activeError ? null : <EmptyState icon="file" title="Nothing to show" detail="This record isn't available right now." />
        ) : (
          <>
            <View style={{ flexDirection: "row", gap: 12 }}>
              {COMPANIES.includes(entity) ? <CompanyTile name={name} size={48} /> : <Avatar initials={initialsOf(name)} size={48} soft />}
              <View style={{ flex: 1, minWidth: 0, gap: 6 }}>
                <Text style={typeScale.section} accessibilityRole="header">
                  {name}
                </Text>
                <View style={{ flexDirection: "row", alignItems: "center", flexWrap: "wrap", gap: 8 }}>
                  {statusOptions?.length && onStatusChange ? (
                    <StatusPicker
                      value={getStatus?.(item) ?? null}
                      options={statusOptions}
                      onChange={(status) => statusMutation.mutateAsync(status)}
                      getVariant={getStatusVariant}
                    />
                  ) : null}
                  {chips?.(item).map((chip) => (
                    <StatusChip key={chip.label} label={chip.label} variant={chip.variant} />
                  ))}
                </View>
              </View>
              {editHref ? <IconButton icon="edit-2" label="Edit record" onPress={() => router.push(editHref(id) as never)} /> : null}
              {remove ? <IconButton icon="trash-2" label="Delete record" disabled={deleteMutation.isPending} onPress={handleDelete} /> : null}
            </View>
            {actions?.(item)}

            {detailSections
              .filter((section) => section.title !== FOOTNOTE_SECTION_TITLE)
              .map((section) => (
                <Card key={section.title} flush>
                  <CardHeader title={section.title} />
                  <Divided>
                    {section.fields.map((field) => (
                      <View key={field.label} style={{ flexDirection: "row", alignItems: "center", gap: 8, paddingHorizontal: 14, paddingVertical: 10, minHeight: 56 }}>
                        <View style={{ flex: 1, minWidth: 0, gap: 1 }}>
                          <Text style={{ ...typeScale.meta, color: ui.muted }}>{field.label}</Text>
                          <Text style={typeScale.row} selectable>
                            {field.value || "Not given"}
                          </Text>
                        </View>
                        {field.copyable && field.value ? (
                          <IconButton
                            icon={copied === field.value ? "check" : "copy"}
                            label={copied === field.value ? `${field.label} copied` : `Copy ${field.label.toLowerCase()}`}
                            onPress={() => void handleCopy(field.value!)}
                          />
                        ) : null}
                        {field.callable && field.value ? <IconButton icon="phone" label={`Call ${field.value}`} onPress={() => handleCall(field.value!)} /> : null}
                      </View>
                    ))}
                  </Divided>
                </Card>
              ))}
            {footnote ? <Text style={{ ...typeScale.small, color: ui.muted, textAlign: "center" }}>{footnote}</Text> : null}
          </>
        )}
      </Screen>
      <ConfirmDialog
        sends
        visible={confirmDeleteVisible}
        title="Delete this record?"
        message={`${name || "It"} will be removed for everyone. This can't be undone.`}
        confirmLabel="Delete"
        destructive
        onConfirm={() => {
          setConfirmDeleteVisible(false)
          deleteMutation.mutate()
        }}
        onCancel={() => setConfirmDeleteVisible(false)}
      />
    </>
  )
}

/** A field's value for reading. Empty is null, and the row says so in words. */
export function detailValue(value: unknown): string {
  if (value == null) return "Not given"
  if (Array.isArray(value)) return value.map((v) => sentence(String(v))).join(", ") || "Not given"
  if (typeof value === "string") {
    // A date with no time isn't midnight in some other timezone.
    if (/^\d{4}-\d{2}-\d{2}(T00:00:00(\.000)?Z)?$/.test(value)) return formatDate(value)
    return /^\d{4}-\d{2}-\d{2}/.test(value) ? formatDateTime(value) : sentence(value)
  }
  return String(value)
}
