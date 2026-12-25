import { NextResponse } from "next/server"

import { auditFromOpsUser } from "@/lib/audit"
import { jsonError, parseId, requireOpsPermissionAccess } from "@/lib/api-utils"
import { prisma } from "@/lib/prisma"
import { bookApproved, refusalMessage } from "@/lib/slots/slot-store"

type Params = { params: Promise<{ id: string }> }

/** Books space for an approved campaign that has none (it was approved before slots existed). */
export async function POST(_req: Request, { params }: Params) {
  const auth = await requireOpsPermissionAccess("campaigns")
  if (auth.error) return auth.error

  const id = parseId((await params).id)
  if (!id) return jsonError("Invalid id", 400)
  if (!(await prisma.campaign.findUnique({ where: { id }, select: { id: true } }))) return jsonError("Not found", 404)

  const refusal = await bookApproved(id)
  if (refusal === "not_approved") return jsonError("Only an approved campaign can be booked here", 409)
  if (refusal === "already_booked") return jsonError("This campaign already has its plays booked", 409)
  if (refusal) return jsonError(refusalMessage(refusal), 400)

  const { name, plays_booked } = await prisma.campaign.findUniqueOrThrow({ where: { id }, select: { name: true, plays_booked: true } })
  if (!plays_booked) return jsonError("Nothing to book: this campaign needs an area, dates that haven't passed and a budget", 400)
  await auditFromOpsUser(auth.access, {
    action: "update",
    entity_type: "campaign",
    entity_id: id,
    summary: `Campaign #${id} "${name}" given ${plays_booked.toLocaleString("en-KE")} plays`,
  })
  return NextResponse.json({ plays: plays_booked })
}
