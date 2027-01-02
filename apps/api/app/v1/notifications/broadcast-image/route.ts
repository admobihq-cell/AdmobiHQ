import { NextResponse } from "next/server"

import { jsonError, requireOpsPermissionAccess } from "@/lib/api-utils"
import { storePicture } from "@/lib/ops-media/pictures"

/** For phone apps installed before the ops Media Manager (/v1/ops/media). Its pictures have no description and aren't listed. */
export async function POST(req: Request) {
  const auth = await requireOpsPermissionAccess("announcements")
  if (auth.error) return auth.error

  const stored = await storePicture(await req.formData().catch(() => null))
  return "error" in stored ? jsonError(stored.error, 400) : NextResponse.json({ url: stored.url }, { status: 201 })
}
