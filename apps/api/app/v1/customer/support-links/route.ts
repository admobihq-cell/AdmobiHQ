import { NextResponse } from "next/server"

import { requireCustomerAccess } from "@/lib/api-utils"
import { listSupportLinks } from "@/lib/support/related"

/** GET /v1/customer/support-links?category= — what the caller can tag on a new support request. */
export async function GET(req: Request) {
  const auth = await requireCustomerAccess({ allow: "restricted" })
  if (auth.error) return auth.error

  const category = new URL(req.url).searchParams.get("category") ?? ""
  return NextResponse.json({ items: await listSupportLinks(auth.access, category) })
}
