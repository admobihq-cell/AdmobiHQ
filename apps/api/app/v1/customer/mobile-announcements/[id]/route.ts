import { NextResponse } from "next/server"

import { jsonError, parseId, requireCustomerAccess } from "@/lib/api-utils"
import { setAnnouncementDeliveryRead } from "@/lib/push/announcement-inbox"

type Params = { params: Promise<{ id: string }> }

/** Flip one announcement's read state in the phone inbox. Body: `{ read: boolean }` (defaults to true). */
export async function PATCH(req: Request, { params }: Params) {
  const auth = await requireCustomerAccess({ allow: "suspended_org" })
  if (auth.error) return auth.error

  const id = parseId((await params).id)
  if (!id) return jsonError("Invalid id", 400)

  const body = (await req.json().catch(() => ({}))) as { read?: unknown }
  const read = body.read === undefined ? true : Boolean(body.read)

  if (!(await setAnnouncementDeliveryRead("customer-mobile", auth.access.userId, id, read))) return jsonError("Not found", 404)
  return NextResponse.json({ success: true })
}
