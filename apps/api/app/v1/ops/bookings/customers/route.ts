import { NextResponse } from "next/server"

import { requireOpsPermissionAccess } from "@/lib/api-utils"
import { findCustomers } from "@/lib/bookings/booking-store"

/** Who a caller might already be: by email, phone or name. */
export async function GET(req: Request) {
  const auth = await requireOpsPermissionAccess("campaigns")
  if (auth.error) return auth.error

  const search = new URL(req.url).searchParams
  return NextResponse.json({
    items: await findCustomers({ email: search.get("email"), phone: search.get("phone"), text: search.get("text") }),
  })
}
