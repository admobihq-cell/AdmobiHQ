import { createElement } from "react"
import { NextResponse } from "next/server"

import {
  LIST_EXPORT_COLUMNS,
  LIST_EXPORT_MAX_ROWS,
  OPS_LISTS,
  listExportSchema,
  toCsv,
  type ListExportColumn,
  type ListExportFormat,
  type ListFilters,
  type OpsListKey,
} from "@workspace/ops-contracts"
import { buildStyledXlsx } from "@workspace/ops-contracts/xlsx"

import { jsonError, parseJsonBody, requireOpsAdminAccess, requireOpsPermissionAccess } from "@/lib/api-utils"
import { latin1 } from "@/lib/pdf/latin1"
import { renderPdf } from "@/lib/pdf/render-pdf"
import { EntityExportPdf, isWideExport } from "@/lib/pdf/templates/entity-export-pdf"
import { prisma } from "@/lib/prisma"
import { ListChangedError, exportRows } from "@/lib/queries/export-rows"
import { checkRateLimit } from "@/lib/rate-limit"

export const maxDuration = 300

const AUDIT_ENTITY: Record<OpsListKey, string> = {
  leads: "lead",
  fleet: "fleet",
  drivers: "driver",
  waitlist: "waitlist",
  media_kit: "media_kit",
  campaigns: "campaign",
  driver_applications: "driver_profile",
  advertiser_orgs: "advertiser_org",
  safety: "safety_incident",
  support: "support_case",
  announcements: "announcement",
  activity: "audit_event",
  users: "platform_user",
}

const FORMAT_NAME: Record<ListExportFormat, string> = { csv: "CSV", xlsx: "Excel", pdf: "PDF" }
const CONTENT_TYPE: Record<ListExportFormat, string> = {
  csv: "text/csv; charset=utf-8",
  xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  pdf: "application/pdf",
}

type Cell = string | number | null

async function buildFile(format: ListExportFormat, title: string, headers: string[], rows: Cell[][]): Promise<Uint8Array> {
  if (format === "csv") {
    const records = rows.map((row) => Object.fromEntries(headers.map((header, i) => [header, row[i]])))
    // Without this mark Excel reads the file as the wrong alphabet and garbles accented names.
    return new TextEncoder().encode(`\uFEFF${toCsv(records, headers)}`)
  }
  const text = rows.map((row) => row.map((cell) => String(cell ?? "")))
  // Every cell is written as text, so Excel never runs one as a formula.
  if (format === "xlsx") return new Uint8Array(await (await buildStyledXlsx(title, headers, text)).arrayBuffer())
  // The PDF font has Latin letters only.
  return renderPdf(
    createElement(EntityExportPdf, {
      title: latin1(title),
      headers: headers.map(latin1),
      rows: text.map((row) => row.map(latin1)),
      generatedAt: new Date().toLocaleDateString("en-KE", { timeZone: "Africa/Nairobi", year: "numeric", month: "short", day: "numeric" }),
    }),
    { landscape: isWideExport(headers), metadata: { title: `Admobi — ${latin1(title)}`, authors: ["Admobi"], creationDate: new Date().toISOString().slice(0, 10) } },
  )
}

/** Vercel cuts off a whole response above about 4.5 MB, but not one that is sent in pieces. */
function inPieces(bytes: Uint8Array): ReadableStream<Uint8Array> {
  const SIZE = 64 * 1024
  let at = 0
  return new ReadableStream({
    pull(controller) {
      if (at >= bytes.length) return controller.close()
      controller.enqueue(bytes.subarray(at, (at += SIZE)))
    },
  })
}

/** "status: won, search". What was typed can be someone's name or email, so only the filter's name is kept. */
function describeFilters(list: OpsListKey, filters: ListFilters): string {
  const known = OPS_LISTS[list].filters
  return Object.entries(filters)
    .map(([name, value]) => (known[name] ? `${name}: ${value}` : name))
    .join(", ")
}

/** Every row that matches a list's filters, as a file. Same permission as the list, recorded in Activity. */
export async function POST(req: Request) {
  const parsed = await parseJsonBody(req, listExportSchema)
  if ("error" in parsed) return parsed.error
  const { list, filters, format } = parsed.data

  const { title, permission } = OPS_LISTS[list]
  const auth = permission === "admin" ? await requireOpsAdminAccess() : await requireOpsPermissionAccess(permission)
  if (auth.error) return auth.error
  const { access } = auth

  // People come from Clerk, which has its own limit that sign-in shares.
  const limited = await checkRateLimit(req, list === "users" ? "ops-export-users" : "ops-export", {
    limit: list === "users" ? 5 : 20,
    windowSeconds: 600,
    identifier: access.userId,
  })
  if (limited) return limited

  try {
    const max = LIST_EXPORT_MAX_ROWS[format]
    const rows = await exportRows(list, filters, max)
    if (!rows) {
      return jsonError(
        `${format === "pdf" ? "A PDF" : "A file"} can hold ${max.toLocaleString("en-KE")} rows, and more than that match. Narrow the filters${format === "pdf" ? ", or choose Excel or CSV" : " and try again"}.`,
        413,
      )
    }

    let columns = LIST_EXPORT_COLUMNS[list] as readonly ListExportColumn<unknown>[]
    if (list === "users" && filters.type === "drivers") columns = columns.filter((column) => column.key !== "company")
    const bytes = await buildFile(format, title, columns.map((c) => c.header), rows.map((row) => columns.map((c) => c.value(row))))

    // Written directly: recordAuditEvent hides a failure, and nothing may leave unrecorded.
    const used = describeFilters(list, filters)
    await prisma.auditEvent.create({
      data: {
        app: "api",
        actor_type: "ops_user",
        actor_user_id: access.userId,
        actor_email: access.email,
        action: "export",
        entity_type: AUDIT_ENTITY[list],
        summary: `Exported ${title} as ${FORMAT_NAME[format]}: ${rows.length} row${rows.length === 1 ? "" : "s"}${used ? ` (${used})` : ""}`,
      },
    })

    return new NextResponse(inPieces(bytes), { headers: { "Content-Type": CONTENT_TYPE[format], "Cache-Control": "no-store" } })
  } catch (error) {
    if (error instanceof ListChangedError) {
      return jsonError("The list changed while we were reading it, so someone could be missing. Nothing was exported. Try again.", 409)
    }
    console.error(`[ops /v1/ops/exports POST] ${list}:`, error)
    return jsonError("We couldn't make this file. Nothing was exported. Try again.", 503)
  }
}
