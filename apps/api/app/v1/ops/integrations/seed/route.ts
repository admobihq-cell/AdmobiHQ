import { NextResponse } from "next/server"

import { SEED_INTEGRATIONS } from "@workspace/ops-contracts/integration-costs"

import { auditFromOpsUser } from "@/lib/audit"
import { jsonError, requireOpsAdminAccess } from "@/lib/api-utils"
import { prisma } from "@/lib/prisma"

/** Loads the starter list, all or nothing, and only into an empty ledger. Same as the console's button. Ops admin only. */
export async function POST() {
  const auth = await requireOpsAdminAccess()
  if (auth.error) return auth.error

  if ((await prisma.integration.count()) > 0) return jsonError("There are integrations here already, so the starter list wasn't added", 409)

  const { count } = await prisma.integration.createMany({
    data: SEED_INTEGRATIONS.map((i) => ({ ...i, updated_by_email: auth.access.email })),
  })
  await auditFromOpsUser(auth.access, {
    action: "create",
    entity_type: "integration",
    summary: `Loaded the starter list of ${count} integrations`,
  })
  return NextResponse.json({ count }, { status: 201 })
}
