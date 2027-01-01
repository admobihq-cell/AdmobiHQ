import { NextResponse } from "next/server"

import { orgBroadcastCreateSchema } from "@workspace/ops-contracts"

import { auditFromOpsUser } from "@/lib/audit"
import { jsonError, parseJsonBody } from "@/lib/api-utils"
import { requireOpsPermission } from "@/lib/auth"
import { canUnsubscribe } from "@/lib/notifications/unsubscribe"
import { NOT_OUR_PICTURE, pictureForMessage } from "@/lib/ops-media/pictures"
import { broadcastToOrgs } from "@/lib/push/broadcast-orgs"

// Email goes out in batches of 100 and renders per recipient; give a big send room.
export const maxDuration = 300

const CHANNEL_LABELS = { in_app: "in-app", push: "push", email: "email" } as const

export async function POST(req: Request) {
  let access: Awaited<ReturnType<typeof requireOpsPermission>>
  try {
    access = await requireOpsPermission("announcements")
  } catch (e) {
    if (e instanceof Response) return e
    return jsonError("Unauthorized", 401)
  }

  const parsed = await parseJsonBody(req, orgBroadcastCreateSchema)
  if ("error" in parsed) return parsed.error
  // 409, not 5xx: the ops screens read a 5xx as "may already be sent".
  if (parsed.data.channels.includes("email") && !canUnsubscribe()) {
    return jsonError("Email can't be sent yet because unsubscribe links aren't set up. Untick Email, or ask an admin to set UNSUBSCRIBE_SECRET.", 409)
  }

  try {
    const picture = await pictureForMessage(parsed.data.image_url)
    if (!picture) return jsonError(NOT_OUR_PICTURE, 400)

    const broadcast = await broadcastToOrgs({ ...parsed.data, ...picture }, { clerkUserId: access.userId, email: access.email })

    await auditFromOpsUser(access, {
      action: "broadcast",
      entity_type: "announcement",
      entity_id: broadcast.id,
      summary: `Messaged ${broadcast.target_count} people in ${parsed.data.org_ids.length} organizations via ${parsed.data.channels.map((c) => CHANNEL_LABELS[c]).join(", ")}`,
    })

    return NextResponse.json(broadcast, { status: 201 })
  } catch (error) {
    console.error("[notifications/broadcast-orgs]", error)
    return jsonError("Failed to send message", 500)
  }
}
