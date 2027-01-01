import { NextResponse } from "next/server"

import { SAFETY_TERMINAL_STATUSES, safetyIncidentMessageCreateSchema } from "@workspace/ops-contracts"

import { auditFromOpsUser } from "@/lib/audit"
import { jsonError, parseId, parseJsonBody, requireOpsPermissionAccess } from "@/lib/api-utils"
import { notifyDriver } from "@/lib/driver/notify-driver"
import { prisma } from "@/lib/prisma"
import { liveChannel, publishLive } from "@/lib/realtime"
import { toIncidentUpdate } from "@/lib/safety/safety-incident"
import { appendSystemUpdate } from "@/lib/safety/safety-incident-store"

type Params = { params: Promise<{ id: string }> }

export async function POST(req: Request, { params }: Params) {
  const auth = await requireOpsPermissionAccess("safety")
  if (auth.error) return auth.error
  const { access } = auth

  const { id: rawId } = await params
  const id = parseId(rawId)
  if (!id) return jsonError("Invalid id", 400)

  const incident = await prisma.safetyIncident.findUnique({ where: { id } })
  if (!incident) return jsonError("Not found", 404)

  const parsed = await parseJsonBody(req, safetyIncidentMessageCreateSchema)
  if ("error" in parsed) return parsed.error

  // Ops is the only side allowed to set this — the driver route hardcodes
  // false. toDriverIncident filters these out of the driver's view.
  const internal = parsed.data.internal_note ?? false
  if (!internal && !incident.driver_clerk_user_id) {
    return jsonError("This person has no account, so a reply wouldn't reach them. Call them, or save a team note.", 400)
  }

  const message = prisma.safetyIncidentUpdate.create({
    data: {
      incident_id: id,
      author_type: "ops",
      author_email: access.email,
      author_clerk_id: access.userId,
      body: parsed.data.body,
      internal_note: internal,
    },
  })
  let created: Awaited<typeof message>
  if (internal) {
    created = await message
  } else {
    // Answering the driver is answering the SOS: it must stop the escalation.
    const [saved, answered] = await prisma.$transaction([
      message,
      prisma.safetyIncident.updateMany({
        where: { id, acknowledged_at: null, status: { notIn: [...SAFETY_TERMINAL_STATUSES] } },
        data: { status: "acknowledged", acknowledged_at: new Date(), acknowledged_by_email: access.email },
      }),
    ])
    created = saved
    if (answered.count > 0) {
      // The message is saved and the driver hasn't been told yet: none of this may stop that.
      await appendSystemUpdate(id, "Status changed to Acknowledged.").catch((error) => console.error("[sos] Couldn't note the acknowledgement:", error))
      await publishLive([liveChannel.ops], { topic: "sos", id, type: "updated", actor: access.userId })
      await auditFromOpsUser(access, {
        action: "update",
        entity_type: "safety_incident",
        entity_id: id,
        summary: `Acknowledged SOS #${id} by replying`,
      })
    }
  }

  // The driver may have put the phone away. The message itself stays off the lock screen.
  if (!created.internal_note && incident.driver_clerk_user_id) {
    try {
      await notifyDriver(incident.driver_clerk_user_id, {
        type: "sos_message",
        title: "New message about your report",
        body: "The Admobi team wrote to you. Open your report to read it.",
        href: `/sos/${id}`,
      })
    } catch (notifyError) {
      console.error("[sos] Failed to notify the driver:", notifyError)
    }
  }

  return NextResponse.json(toIncidentUpdate(created), { status: 201 })
}
