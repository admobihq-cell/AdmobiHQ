import { useState } from "react"
import { Button, IconButton } from "@workspace/mobile-ui"
import { Alert } from "react-native"

import type { DocumentExportRequest } from "@workspace/ops-contracts"

import { BottomSheetPicker } from "@/components/ui/bottom-sheet-picker"
import { formatOpsError } from "@/lib/format-error"
import { API_URL, useOpsClient } from "@/lib/ops-client"
import { exportRows, tableCells, type ExportColumn, type ExportKind } from "@/lib/export-list"

/**
 * "Export" for a list: pick CSV, Excel or PDF, then the file goes to the share sheet. An icon beside a search box
 * when it says just "Export", a worded button otherwise.
 */
export function ExportButton({
  label = "Export",
  onExport,
}: {
  label?: string
  onExport: (kind: ExportKind) => Promise<void>
}) {
  const [open, setOpen] = useState(false)
  const [busy, setBusy] = useState(false)

  const run = async (kind: ExportKind) => {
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
      {label === "Export" ? (
        <IconButton icon="share" label={busy ? "Exporting" : "Export"} size={44} disabled={busy} onPress={() => setOpen(true)} />
      ) : (
        <Button size="medium" kind="secondary" icon="share" label={label} loading={busy} onPress={() => setOpen(true)} />
      )}
      <BottomSheetPicker
        visible={open}
        onClose={() => setOpen(false)}
        title="Export as"
        value=""
        options={[
          { value: "xlsx", label: "Excel" },
          { value: "csv", label: "CSV" },
          { value: "pdf", label: "PDF" },
        ]}
        onSelect={(v) => void run(v as ExportKind)}
      />
    </>
  )
}

/** Export for a list that holds its rows: just the selected ones while any are selected. The API stops at 500 rows, so Excel and PDF do too. */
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
  selectedIds?: Set<number>
}) {
  const client = useOpsClient()
  const selected = (selectedIds?.size ?? 0) > 0
  if (rows.length === 0) return null
  return (
    <ExportButton
      label={selected ? "Export selected" : "Export"}
      onExport={async (kind) => {
        const wanted = selected ? rows.filter((row) => "id" in row && selectedIds!.has(row.id as number)) : rows
        const { headers, cells } = tableCells(columns, kind === "csv" ? wanted : wanted.slice(0, 500))
        await exportRows({ client, kind, entity, title, headers, rows: cells, selected })
      }}
    />
  )
}
