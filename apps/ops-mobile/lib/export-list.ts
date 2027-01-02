import * as FileSystem from "expo-file-system/legacy"
import * as Sharing from "expo-sharing"
import type { OpsClient } from "@workspace/ops-api-client"
import { cellText, exportFileName, isCsvBase64, isPdfBase64, isXlsxBase64, toCsv, type DocumentExportRequest } from "@workspace/ops-contracts"

export type ExportKind = "csv" | "xlsx" | "pdf"

const FILE_TYPE: Record<ExportKind, { mimeType: string; UTI: string }> = {
  csv: { mimeType: "text/csv", UTI: "public.comma-separated-values-text" },
  xlsx: { mimeType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", UTI: "org.openxmlformats.spreadsheetml.sheet" },
  pdf: { mimeType: "application/pdf", UTI: "com.adobe.pdf" },
}

export type ExportColumn<T> = { header: string; value: (row: T) => string | number | null | undefined }

/** Blob to base64 through FileReader: React Native's Blob has no `arrayBuffer()`, but reading a data URL works. */
export function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onerror = () => reject(new Error("Couldn't read the file"))
    reader.onloadend = () => resolve(String(reader.result).split(",")[1] ?? "")
    reader.readAsDataURL(blob)
  })
}

async function writeFile(uri: string, blob: Blob, kind: ExportKind): Promise<void> {
  const base64 = await blobToBase64(blob)
  if (kind === "pdf" && !isPdfBase64(base64)) throw new Error("The server didn't return a PDF. Try again in a moment.")
  if (kind === "xlsx" && !isXlsxBase64(base64)) throw new Error("The server didn't return an Excel file. Try CSV instead.")
  if (kind === "csv" && !isCsvBase64(base64)) throw new Error("The server didn't return a CSV file. Try again in a moment.")
  await FileSystem.writeAsStringAsync(uri, base64, { encoding: FileSystem.EncodingType.Base64 })
}

/** Opens the share sheet on a PDF the API made, such as an invoice. */
export async function sharePdf(blob: Blob, fileName: string, title: string): Promise<void> {
  if (!(await Sharing.isAvailableAsync())) throw new Error("Sharing isn't available on this device")
  const uri = `${FileSystem.cacheDirectory}${fileName}`
  await writeFile(uri, blob, "pdf")
  await Sharing.shareAsync(uri, { mimeType: "application/pdf", UTI: "com.adobe.pdf", dialogTitle: title })
}

/** Opens the share sheet on a list file the API made from every matching row. */
export async function shareFullExport({ load, kind, title }: { load: () => Promise<Blob>; kind: ExportKind; title: string }): Promise<void> {
  if (!(await Sharing.isAvailableAsync())) throw new Error("Sharing isn't available on this device")
  const uri = `${FileSystem.cacheDirectory}${exportFileName(title, "all", kind)}`
  await writeFile(uri, await load(), kind)
  await Sharing.shareAsync(uri, { ...FILE_TYPE[kind], dialogTitle: `Export ${title}` })
}

/**
 * Writes `rows` to a CSV, Excel or PDF file in the cache folder and opens the share sheet. Exactly the rows given:
 * the visible list, or the selection (the API makes the Excel and PDF files, and stops at 500 rows). Same file names as ops web.
 */
export async function exportRows({
  client,
  kind,
  entity,
  title,
  headers,
  rows,
  selected,
}: {
  client: OpsClient
  kind: ExportKind
  entity: DocumentExportRequest["entity"]
  title: string
  headers: string[]
  rows: string[][]
  /** True when the rows are a selection, so the file name says so, as on the web. */
  selected?: boolean
}): Promise<void> {
  if (!rows.length) return
  if (!(await Sharing.isAvailableAsync())) throw new Error("Sharing isn't available on this device")

  const fileName = exportFileName(title, selected ? "selected" : null, kind)
  const uri = `${FileSystem.cacheDirectory}${fileName}`

  if (kind === "csv") {
    const records = rows.map((row) => Object.fromEntries(headers.map((h, i) => [h, row[i]])))
    // Without the mark at the start, Excel garbles accented names.
    await FileSystem.writeAsStringAsync(uri, `\uFEFF${toCsv(records, headers)}`, { encoding: FileSystem.EncodingType.UTF8 })
  } else {
    await writeFile(uri, await client.documents.export({ entity, title, headers, rows, format: kind }), kind)
  }

  await Sharing.shareAsync(uri, {
    ...FILE_TYPE[kind],
    dialogTitle: `Export ${title}`,
  })
}

/** Applies the columns to the rows: the string cells every format takes. */
export function tableCells<T>(columns: ExportColumn<T>[], rows: T[]): { headers: string[]; cells: string[][] } {
  return { headers: columns.map((c) => c.header), cells: rows.map((row) => columns.map((c) => cellText(c.value(row)))) }
}
