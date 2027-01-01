import { NextResponse } from "next/server"

import { safetyIncidentCreateSchema } from "@workspace/ops-contracts"

import { auditFromDriverUser } from "@/lib/audit"
import { jsonError, parseJsonBody, requireDriverAccess } from "@/lib/api-utils"
import { prisma } from "@/lib/prisma"
import { checkRateLimit } from "@/lib/rate-limit"
import { createIncident } from "@/lib/safety/create-incident"
import { toDriverIncident, toDriverIncidentSummary } from "@/lib/safety/safety-incident"

// The alerts run on after the answer.
export const maxDuration = 300

export async function POST(req: Request) {
  const auth = await requireDriverAccess({ allow: "restricted" })
  if (auth.error) return auth.error

  // Tighter than the support form's 5/60s: a genuine emergency is one report,
  // and this endpoint pages every ops device on the account. Counted per driver,
  // never per IP: phones on one carrier share an address, and one driver's
  // reports must not block another's.
  const limited = await checkRateLimit(req, "sos-create", {
    limit: 3,
    windowSeconds: 300,
    identifier: auth.access.userId,
  })
  if (limited) return limited

  const parsed = await parseJsonBody(req, safetyIncidentCreateSchema)
  if ("error" in parsed) return parsed.error

  const data = parsed.data

  try {
    // Snapshot name/phone rather than joining at read time — ops needs a number
    // to call in the first thirty seconds, and that must not depend on the
    // profile still existing or holding the same number weeks later.
    const profile = await prisma.driverProfile.findUnique({
      where: { clerk_user_id: auth.access.userId },
      select: { full_name: true, phone: true },
    })

    const incident = await createIncident(
      {
        driver_clerk_user_id: auth.access.userId,
        driver_name: profile?.full_name ?? null,
        driver_phone: profile?.phone ?? null,
        type: data.type,
        description: data.description ?? null,
        reported_lat: data.reported_lat ?? null,
        reported_lng: data.reported_lng ?? null,
        reported_accuracy_m: data.reported_accuracy_m ?? null,
      },
      (filed) =>
        auditFromDriverUser(auth.access.userId, {
          action: "create",
          entity_type: "safety_incident",
          entity_id: filed.id,
          summary: `Filed SOS #${filed.id} (${filed.type})`,
        }),
    )

    return NextResponse.json(
      { success: true, data: toDriverIncident(incident, [], []) },
      { status: 201 },
    )
  } catch (error) {
    console.error("[sos] Failed to create incident:", error)
    return jsonError("Failed to file the report", 500)
  }
}

export async function GET() {
  const auth = await requireDriverAccess({ allow: "restricted" })
  if (auth.error) return auth.error

  const rows = await prisma.safetyIncident.findMany({
    where: { driver_clerk_user_id: auth.access.userId },
    orderBy: { created_at: "desc" },
    take: 50,
    include: { _count: { select: { photos: true } } },
  })

  return NextResponse.json({
    items: rows.map((row) => toDriverIncidentSummary(row, row._count.photos)),
  })
}
