import { NextResponse } from "next/server"

import { exportFileName } from "@workspace/ops-contracts"

import { listStatements } from "@/lib/analytics/finance-queries"
import { jsonError, requireCustomerPermissionAccess } from "@/lib/api-utils"
import { walletStatementPdf } from "@/lib/reports/wallet-statement"

type Params = { params: Promise<{ month: string }> }

/** One month of the wallet ledger as a PDF. A month with no rows answers 404. */
export async function GET(_req: Request, { params }: Params) {
  const auth = await requireCustomerPermissionAccess("billing:read", { allow: "restricted" })
  if (auth.error) return auth.error

  const { month } = await params
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) return jsonError("month must be YYYY-MM", 400)

  const { orgId } = auth.access
  const statement = (await listStatements(orgId)).find((s) => s.month === month)
  if (!statement) return jsonError("Not found", 404)

  try {
    return new NextResponse(Buffer.from(await walletStatementPdf(orgId, statement)), {
      status: 200,
      headers: {
        "Content-Type": "application/pdf",
        "Content-Disposition": `attachment; filename="${exportFileName("wallet statement", month, "pdf")}"`,
      },
    })
  } catch (error: unknown) {
    console.error("[customer /v1/customer/finance/statements/[month]/pdf GET]", error)
    return jsonError("PDF generation failed", 500)
  }
}
