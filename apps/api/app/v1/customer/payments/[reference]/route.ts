import { NextResponse } from "next/server"

import { jsonError, requireCustomerPermissionAccess } from "@/lib/api-utils"
import { refreshPayment } from "@/lib/payments/start-checkout"

type Params = { params: Promise<{ reference: string }> }

/** Polled by the payment return page and the mobile app after checkout. */
export async function GET(_req: Request, { params }: Params) {
  let auth = await requireCustomerPermissionAccess("billing:read", { allow: "restricted" })
  const seesBilling = !auth.error
  if (auth.error) auth = await requireCustomerPermissionAccess("campaigns:submit", { allow: "restricted" })
  if (auth.error) return auth.error

  const { reference } = await params
  if (!/^adm-pay-[0-9a-f]{12}$/.test(reference)) return jsonError("Not found", 404)

  const view = await refreshPayment(reference, auth.access.orgId)
  // Someone who can only submit campaigns may follow a campaign payment, but never sees an invoice's money.
  if (!view || (view.billingDocumentId && !seesBilling)) return jsonError("Not found", 404)
  return NextResponse.json(view)
}
