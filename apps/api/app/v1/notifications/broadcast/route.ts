import { NextResponse } from "next/server"

import { broadcastCreateSchema } from "@workspace/ops-contracts"

import { auditFromOpsUser, recordAuditEvent } from "@/lib/audit"
import { jsonError, parseJsonBody, timingSafeEqual } from "@/lib/api-utils"
import { requireOpsPermission } from "@/lib/auth"
import { NOT_OUR_PICTURE, pictureForMessage } from "@/lib/ops-media/pictures"
import { broadcastAnnouncement } from "@/lib/push/broadcast-announcement"

export const maxDuration = 60

/** The OTA-update notifier sends `Authorization: Bearer $RELEASE_BROADCAST_SECRET`.
 * Its own secret, not CRON_SECRET, so holding the cron secret can't push to every user (#200). */
function hasReleaseSecret(req: Request): boolean {
  const secret = process.env.RELEASE_BROADCAST_SECRET?.trim()
  if (!secret) return false
  return timingSafeEqual(req.headers.get("authorization") ?? "", `Bearer ${secret}`)
}

const SYSTEM_SENDER = { clerkUserId: "system", email: "release-bot@admobihq.com" }

export async function POST(req: Request) {
  const isSystemCaller = hasReleaseSecret(req)

  let access: Awaited<ReturnType<typeof requireOpsPermission>> | null = null
  if (!isSystemCaller) {
    try {
      access = await requireOpsPermission("announcements")
    } catch (e) {
      if (e instanceof Response) return e
      return jsonError("Unauthorized", 401)
    }
  }

  const parsed = await parseJsonBody(req, broadcastCreateSchema)
  if ("error" in parsed) return parsed.error

  // The release secret may only send the plain "new update" notice to customer-mobile.
  if (
    isSystemCaller &&
    (parsed.data.category !== "system" ||
      parsed.data.image_url ||
      parsed.data.target_apps.join() !== "customer-mobile")
  ) {
    return jsonError("The release secret can only send a system notice to customer-mobile", 403)
  }

  try {
    const picture = await pictureForMessage(parsed.data.image_url)
    if (!picture) return jsonError(NOT_OUR_PICTURE, 400)

    const broadcast = await broadcastAnnouncement(
      { ...parsed.data, ...picture },
      access ? { clerkUserId: access.userId, email: access.email } : SYSTEM_SENDER,
    )

    if (access) {
      await auditFromOpsUser(access, {
        action: "broadcast",
        entity_type: "announcement",
        entity_id: broadcast.id,
        summary: `Broadcast "${broadcast.title}" to ${broadcast.target_count} recipients`,
      })
    } else {
      await recordAuditEvent({
        app: "api",
        actor_type: "system",
        actor_user_id: null,
        actor_email: SYSTEM_SENDER.email,
        action: "broadcast",
        entity_type: "announcement",
        entity_id: broadcast.id,
        summary: `Broadcast "${broadcast.title}" to ${broadcast.target_count} recipients (automated OTA release notice)`,
      })
    }

    return NextResponse.json(broadcast, { status: 201 })
  } catch (error) {
    console.error("[notifications/broadcast]", error)
    return jsonError("Failed to send broadcast", 500)
  }
}
