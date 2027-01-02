import { NextResponse } from "next/server"

import { requireDriverAccess } from "@/lib/api-utils"
import { listAnnouncementDeliveries } from "@/lib/push/announcement-inbox"

export async function GET(req: Request) {
  const auth = await requireDriverAccess({ allow: "restricted" })
  if (auth.error) return auth.error

  const cursor = new URL(req.url).searchParams.get("cursor")
  return NextResponse.json(await listAnnouncementDeliveries("driver-mobile", auth.access.userId, cursor))
}
