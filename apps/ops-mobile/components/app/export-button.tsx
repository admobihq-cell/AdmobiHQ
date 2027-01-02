import { useState } from "react"
import { Button, Card, Divided, IconButton, Row, Sheet, Text, type as typeScale, useUi, type IconName } from "@workspace/mobile-ui"
import { ActivityIndicator, Alert, View } from "react-native"

import {
  exportOrder,
  LIST_EXPORT_COLUMNS,
  LIST_EXPORT_MAX_ROWS,
  OPS_LISTS,
  type DocumentExportRequest,
  type OpsListKey,
  type OpsListRow,
} from "@workspace/ops-contracts"

import { formatOpsError } from "@/lib/format-error"
import { API_URL, useOpsClient } from "@/lib/ops-client"
import { exportRows, shareFullExport, tableCells, type ExportColumn, type ExportKind } from "@/lib/export-list"
import type { ListView } from "@/lib/use-list-view"

const KINDS: { value: ExportKind; label: string; icon: IconName }[] = [
  { value: "xlsx", label: "Excel", icon: "grid" },
  { value: "csv", label: "CSV", icon: "file-text" },
  { value: "pdf", label: "PDF", icon: "file" },
]
/** Rows the API takes when the phone sends them itself. */
const MAX_SENT_ROWS = 500
const count = (n: number) => n.toLocaleString("en-KE")

/** A set of rows to export. */
type Choice = {
  /** What the rows are, when there is more than one set to choose from. */
  title?: string
  detail?: string
  rows?: number
  /** The most rows a file of each kind can hold. */
  max?: Record<ExportKind, number>
  onExport: (kind: ExportKind) => Promise<void>
}

/**
 * "Export" for a list: pick CSV, Excel or PDF, then the file goes to the share sheet. An icon beside a search box
 * when it says just "Export", a worded button otherwise.
 */
export function ExportButton({ label = "Export", choices, disabled = false }: { label?: string; choices: Choice[]; disabled?: boolean }) {
  const ui = useUi()
  const [open, setOpen] = useState(false)
  const [busy, setBusy] = useState(false)

  const run = async (kind: ExportKind, onExport: Choice["onExport"]) => {
    setOpen(false)
    if (busy) return
    setBusy(true)
    try {
      await onExport(kind)
    } catch (e) {
      Alert.alert("Couldn't export", formatOpsError(e, API_URL))
    } finally {
      setBusy(false)
    }
  }

  return (
    <>
      {label !== "Export" ? (
        <Button size="medium" kind="secondary" icon="share" label={label} loading={busy} disabled={disabled} onPress={() => setOpen(true)} />
      ) : busy ? (
        // A file of every row can take a while.
        <View accessible accessibilityRole="progressbar" accessibilityLabel="Making your file" accessibilityLiveRegion="polite" style={{ width: 44, height: 44, alignItems: "center", justifyContent: "center" }}>
          <ActivityIndicator color={ui.text} />
        </View>
      ) : (
        <IconButton icon="share" label="Export" size={44} disabled={disabled} onPress={() => setOpen(true)} />
      )}
      <Sheet visible={open && !disabled} onClose={() => setOpen(false)} title="Export as">
        {choices.map((choice, i) => (
          <View key={choice.title ?? i} style={{ gap: 8 }}>
            {choice.title ? (
              <View>
                <Text style={typeScale.label} accessibilityRole="header">
                  {choice.title}
                </Text>
                {choice.detail ? <Text style={{ ...typeScale.meta, color: ui.muted }}>{choice.detail}</Text> : null}
              </View>
            ) : null}
            <Card flush>
              <Divided>
                {KINDS.map((kind) => {
                  const max = choice.max?.[kind.value] ?? Infinity
                  const tooMany = (choice.rows ?? 0) > max
                  return (
                    <Row
                      key={kind.value}
                      icon={kind.icon}
                      title={kind.label}
                      detail={tooMany ? `Holds ${count(max)} rows at most. Narrow the filters first.` : undefined}
                      accessibilityLabel={choice.title ? `${kind.label}, ${choice.title}` : kind.label}
                      onPress={tooMany ? undefined : () => void run(kind.value, choice.onExport)}
                    />
                  )
                })}
              </Divided>
            </Card>
          </View>
        ))}
      </Sheet>
    </>
  )
}

/** Export for a list that holds its rows: just the selected ones while any are selected. The API stops at 500 rows, so Excel and PDF do too. Lists in `OPS_LISTS` use `FilteredExportButton`. */
export function ListExportButton<T extends object>({
  entity,
  title,
  columns,
  rows,
  selectedIds,
}: {
  entity: DocumentExportRequest["entity"]
  title: string
  columns: ExportColumn<T>[]
  rows: T[]
  selectedIds?: ReadonlySet<string | number>
}) {
  const client = useOpsClient()
  const selected = (selectedIds?.size ?? 0) > 0
  return (
    <ExportButton
      label={selected ? "Export selected" : "Export"}
      disabled={rows.length === 0}
      choices={[
        {
          onExport: async (kind) => {
            const wanted = selected ? rows.filter((row) => "id" in row && selectedIds!.has(row.id as string | number)) : rows
            const { headers, cells } = tableCells(columns, kind === "csv" ? wanted : wanted.slice(0, MAX_SENT_ROWS))
            await exportRows({ client, kind, entity, title, headers, rows: cells, selected })
          },
        },
      ]}
    />
  )
}

/**
 * Export for a list in `OPS_LISTS`: the selected rows while any are selected, or else the rows loaded so far or, made
 * by the API, every row that matches the filters. Both have the same columns. With no rows it is turned off, not taken
 * away: a file still being made keeps its spinner while another filter loads, so a second one can't start.
 */
export function FilteredExportButton<K extends OpsListKey>({
  list,
  listKey,
  rows,
  total,
  newestOf,
  selectedIds,
}: {
  list: ListView
  /** Same as `list.key`; gives `rows` its type. */
  listKey: K
  rows: OpsListRow<K>[]
  /** Every row that matches. Leave it out when the rows aren't the filtered list, and only they can be exported. */
  total?: number
  /** How many there are, when `rows` are only the newest of them and no more can be loaded. */
  newestOf?: number
  selectedIds?: ReadonlySet<string | number>
}) {
  const client = useOpsClient()
  const { title, permission } = OPS_LISTS[listKey]
  const selected = (selectedIds?.size ?? 0) > 0
  const disabled = rows.length === 0

  const these = async (kind: ExportKind) => {
    const wanted = selected ? rows.filter((row) => selectedIds!.has(row.id)) : rows
    const columns = LIST_EXPORT_COLUMNS[listKey] as unknown as (ExportColumn<OpsListRow<K>> & { key: string })[]
    // Drivers have no company, and their list shows none.
    const { headers, cells } = tableCells(list.filters.type === "drivers" ? columns.filter((c) => c.key !== "company") : columns, wanted)
    await exportRows({ client, kind, entity: permission, title, headers, rows: cells, selected })
  }
  const sent = { csv: Infinity, xlsx: MAX_SENT_ROWS, pdf: MAX_SENT_ROWS }
  if (selected) return <ExportButton label="Export selected" disabled={disabled} choices={[{ rows: selectedIds!.size, max: sent, onExport: these }]} />
  // Everything is loaded already, and fits whichever file is chosen.
  if (total === undefined || (total <= rows.length && rows.length <= MAX_SENT_ROWS)) {
    const short = newestOf !== undefined && newestOf > rows.length
    return (
      <ExportButton
        disabled={disabled}
        choices={[{ title: short ? `The newest ${count(rows.length)} of ${count(newestOf)}` : undefined, rows: rows.length, max: sent, onExport: these }]}
      />
    )
  }
  return (
    <ExportButton
      disabled={disabled}
      choices={[
        { title: `The ${count(rows.length)} loaded so far`, rows: rows.length, max: sent, onExport: these },
        {
          title: `All ${count(total)} matching`,
          detail: exportOrder(list.filters),
          rows: total,
          max: LIST_EXPORT_MAX_ROWS,
          onExport: (kind) =>
            shareFullExport({ kind, title, load: () => client.exports.list({ list: listKey, filters: list.filters, format: kind }) }),
        },
      ]}
    />
  )
}
