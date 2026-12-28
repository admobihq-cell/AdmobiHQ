import { NextResponse } from "next/server"

import { auditFromOpsUser } from "@/lib/audit"
import { jsonError, parseId, parseJsonBody, requireOpsPermissionAccess } from "@/lib/api-utils"
import { prisma } from "@/lib/prisma"
import { waitlistUpdateSchema } from "@/lib/validation/schemas"

type Params = { params: Promise<{ id: string }> }

export async function GET(_req: Request, { params }: Params) {
  const auth = await requireOpsPermissionAccess("waitlist")
  if (auth.error) return auth.error

  const { id: rawId } = await params
  const id = parseId(rawId)
  if (!id) return jsonError("Invalid id", 400)

  const item = await prisma.waitlistEntry.findUnique({ where: { id } })
  if (!item) return jsonError("Not found", 404)

  return NextResponse.json(item)
}

export async function PATCH(req: Request, { params }: Params) {
  const auth = await requireOpsPermissionAccess("waitlist")
  if (auth.error) return auth.error
  const { access } = auth

  const { id: rawId } = await params
  const id = parseId(rawId)
  if (!id) return jsonError("Invalid id", 400)

  const parsed = await parseJsonBody(req, waitlistUpdateSchema)
  if ("error" in parsed) return parsed.error

  if (parsed.data.email) {
    const taken = await prisma.waitlistEntry.findUnique({ where: { email: parsed.data.email }, select: { id: true } })
    if (taken && taken.id !== id) return jsonError("Another waitlist entry, maybe a deleted one, already has that email", 409)
  }

  const data = await prisma.waitlistEntry.update({
    where: { id },
    data: parsed.data,
  })

  await auditFromOpsUser(access, {
    action: "update",
    entity_type: "waitlist",
    entity_id: id,
    summary: `Updated waitlist #${id}`,
    metadata: parsed.data as Record<string, unknown>,
  })

  return NextResponse.json(data)
}

export async function DELETE(_req: Request, { params }: Params) {
  const auth = await requireOpsPermissionAccess("waitlist")
  if (auth.error) return auth.error
  const { access } = auth

  const { id: rawId } = await params
  const id = parseId(rawId)
  if (!id) return jsonError("Invalid id", 400)

  const existing = await prisma.waitlistEntry.findUnique({ where: { id } })
  if (!existing) return jsonError("Not found", 404)
  if (existing.deleted_at) return NextResponse.json({ success: true })

  await prisma.waitlistEntry.update({
    where: { id },
    data: { deleted_at: new Date(), deleted_by_email: access.email },
  })
  await auditFromOpsUser(access, {
    action: "delete",
    entity_type: "waitlist",
    entity_id: id,
    summary: `Deleted waitlist #${id}`,
  })
  return NextResponse.json({ success: true })
}
