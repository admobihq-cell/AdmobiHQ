import { toast } from "sonner"

import { formatApiError, type OpsClient } from "@workspace/ops-api-client"
import {
  LIST_EXPORT_COLUMNS,
  OPS_LISTS,
  exportFileName,
  type DocumentExportRequest,
  type ListExportColumn,
  type ListFilters,
  type OpsListKey,
  type OpsListRow,
} from "@workspace/ops-contracts"

import { downloadBlob, downloadCsv, downloadPdf, toCsv } from "@/lib/format"
import { buildStyledXlsx } from "@workspace/ops-contracts/xlsx"

export type ExportFormat = "csv" | "pdf" | "xlsx"

export type ExportColumn<T> = ListExportColumn<T>

/** Exports exactly the rows given: the visible page, or the selection. `exportAllRows` is the one for everything. */
export async function exportTableRows<T>({
  format,
  title,
  scope,
  columns,
  rows,
  entity,
  client,
}: {
  format: ExportFormat
  title: string
  scope: "selected" | null
  columns: ExportColumn<T>[]
  rows: T[]
  entity: DocumentExportRequest["entity"]
  client: OpsClient
}): Promise<void> {
  if (!rows.length) return
  const headers = columns.map((c) => c.header)
  const cells = () =>
    rows.map((row) => columns.map((c) => String(c.value(row) ?? "")))

  try {
    if (format === "csv") {
      const records = rows.map((row) =>
        Object.fromEntries(columns.map((c) => [c.header, c.value(row)]))
      )
      // Without the mark at the start, Excel garbles accented names.
      downloadCsv(
        exportFileName(title, scope, "csv"),
        `\uFEFF${toCsv(records, headers)}`
      )
    } else if (format === "pdf") {
      const blob = await client.documents.export({
        entity,
        title,
        headers,
        rows: cells(),
      })
      downloadPdf(exportFileName(title, scope, "pdf"), blob)
    } else {
      const blob = await buildStyledXlsx(title, headers, cells())
      downloadBlob(exportFileName(title, scope, "xlsx"), blob)
    }
  } catch (e) {
    toast.error(formatApiError(e))
    return
  }

  if (scope === "selected") {
    toast.success(
      `Exported ${rows.length} record${rows.length === 1 ? "" : "s"}`
    )
  }
}

type ListExport<K extends OpsListKey> = {
  list: K
  filters: ListFilters
  format: ExportFormat
  client: OpsClient
}

/** The rows on screen or ticked, with the same columns as the export of everything. */
export function exportListRows<K extends OpsListKey>({
  list,
  filters,
  rows,
  ...rest
}: ListExport<K> & {
  rows: OpsListRow<K>[]
  scope: "selected" | null
}): Promise<void> {
  const columns = [...LIST_EXPORT_COLUMNS[list]] as ExportColumn<OpsListRow<K>>[]
  return exportTableRows({
    ...rest,
    rows,
    title: OPS_LISTS[list].title,
    entity: OPS_LISTS[list].permission,
    // Drivers have no company, and their page shows no such column.
    columns:
      filters.type === "drivers"
        ? columns.filter((column) => column.key !== "company")
        : columns,
  })
}

/** Every row that matches the filters, made by the API. */
export async function exportAllRows<K extends OpsListKey>({
  list,
  filters,
  format,
  client,
}: ListExport<K>): Promise<void> {
  const id = toast.loading("Making your file…")
  try {
    const blob = await client.exports.list({ list, filters, format })
    downloadBlob(exportFileName(OPS_LISTS[list].title, "all", format), blob)
    toast.success("Your file is ready", { id })
  } catch (e) {
    toast.error(formatApiError(e), { id })
  }
}
