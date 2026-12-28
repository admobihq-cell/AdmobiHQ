import { NextResponse } from "next/server"

import { paginationSchema } from "@workspace/ops-contracts"

import { auditFromOpsUser } from "@/lib/audit"
import { jsonError, parseJsonBody, requireOpsPermissionAccess } from "@/lib/api-utils"
import { prisma } from "@/lib/prisma"
import { listWaitlist } from "@/lib/queries/entities"
import { waitlistCreateSchema } from "@/lib/validation/schemas"

export async function GET(req: Request) {
  const auth = await requireOpsPermissionAccess("waitlist")
  if (auth.error) return auth.error

  const { searchParams } = new URL(req.url)
  const params = paginationSchema.parse({
    page: searchParams.get("page") ?? 1,
    pageSize: searchParams.get("pageSize") ?? 20,
    search: searchParams.get("search") ?? undefined,
    sortDir: searchParams.get("sortDir") ?? "desc",
  })

  try {
    const result = await listWaitlist(params)
    return NextResponse.json(result)
  } catch (error: unknown) {
    console.error("[ops /api/waitlist GET]", error)
    return jsonError(
      error instanceof Error ? error.message : "Database query failed",
      503,
    )
  }
}

export async function POST(req: Request) {
  const auth = await requireOpsPermissionAccess("waitlist")
  if (auth.error) return auth.error
  const { access } = auth

  const parsed = await parseJsonBody(req, waitlistCreateSchema)
  if ("error" in parsed) return parsed.error

  // Emails are unique, deleted entries included: adding a deleted one again brings it back.
  const existing = await prisma.waitlistEntry.findUnique({ where: { email: parsed.data.email } })
  if (existing && !existing.deleted_at) return jsonError("That email is already on the waitlist", 409)
  const fields = {
    source: parsed.data.source ?? "manual",
    name: parsed.data.name ?? null,
    persona: parsed.data.persona ?? null,
  }
  const data = await prisma.waitlistEntry.upsert({
    where: { email: parsed.data.email },
    create: { email: parsed.data.email, ...fields },
    update: { ...fields, deleted_at: null, deleted_by_email: null },
  })

  await auditFromOpsUser(access, {
    action: "create",
    entity_type: "waitlist",
    entity_id: data.id,
    summary: `Created waitlist #${data.id} (${data.email})`,
  })

  return NextResponse.json(data, { status: 201 })
}
