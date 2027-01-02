import { NextResponse } from "next/server"

import { OPS_MEDIA_PERMISSIONS, messagePictureSchema } from "@workspace/ops-contracts"

import { jsonError, parseId, parseJsonBody, requireOpsPermissionAccess } from "@/lib/api-utils"
import { auditFromOpsUser } from "@/lib/audit"
import { messagePicture } from "@/lib/ops-media/media-store"

type Params = { params: Promise<{ id: string }> }

/** Makes a file ready for an announcement or a greeting: a public copy, cut to 1200 by 600, made once per file. */
export async function POST(req: Request, { params }: Params) {
  const auth = await requireOpsPermissionAccess(OPS_MEDIA_PERMISSIONS)
  if (auth.error) return auth.error

  const id = parseId((await params).id)
  if (!id) return jsonError("Invalid file id", 400)
  const parsed = await parseJsonBody(req, messagePictureSchema)
  if ("error" in parsed) return parsed.error

  try {
    const result = await messagePicture(id, parsed.data.alt)
    if ("error" in result) return jsonError(result.error, result.status)
    if (result.made) {
      await auditFromOpsUser(auth.access, { action: "update", entity_type: "ops_media_asset", entity_id: id, summary: `Made a public copy of "${result.picture.name}" for messages` })
    }
    return NextResponse.json(result.picture)
  } catch (error) {
    console.error("[ops/media message-picture]", error)
    return jsonError("We couldn't get that picture ready. Try again in a moment.", 502)
  }
}
