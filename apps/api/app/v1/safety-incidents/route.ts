import { NextResponse } from "next/server"

import { Prisma, type SafetyIncident } from "@prisma/client"

import { SAFETY_TERMINAL_STATUSES, paginationSchema, safetyIncidentLogSchema } from "@workspace/ops-contracts"

import { jsonError, parseJsonBody, requireOpsPermissionAccess } from "@/lib/api-utils"
import { auditFromOpsUser } from "@/lib/audit"
import { prisma } from "@/lib/prisma"
import { listSafetyIncidents } from "@/lib/queries/entities"
import { checkRateLimit } from "@/lib/rate-limit"
import { createIncident, ensureTimers } from "@/lib/safety/create-incident"
import { phoneDigits, toOpsIncident } from "@/lib/safety/safety-incident"

// The alerts run on after the answer.
export const maxDuration = 300

export async function GET(req: Request) {
  const auth = await requireOpsPermissionAccess("safety")
  if (auth.error) return auth.error

  const { searchParams } = new URL(req.url)
  const params = paginationSchema.parse({
    page: searchParams.get("page") ?? 1,
    pageSize: searchParams.get("pageSize") ?? 20,
    search: searchParams.get("search") ?? undefined,
    sortBy: searchParams.get("sortBy") ?? "created_at",
    sortDir: searchParams.get("sortDir") ?? "desc",
  })

  try {
    const result = await listSafetyIncidents({
      ...params,
      status: searchParams.get("status") ?? undefined,
      type: searchParams.get("type") ?? undefined,
      severity: searchParams.get("severity") ?? undefined,
    })

    // listSafetyIncidents returns rows already serialized by toPaginatedResult
    // (Dates -> ISO strings), so this only reshapes: the relation count
    // becomes photo_count, and the driver's Clerk user id is dropped — ops
    // addresses a driver by name and phone, never by auth id.
    return NextResponse.json({
      ...result,
      items: result.items.map(({ _count, driver_clerk_user_id, ...row }) => ({
        ...row,
        has_account: driver_clerk_user_id !== null,
        photo_count: _count.photos,
      })),
    })
  } catch (error) {
    console.error("[ops /safety-incidents GET]", error)
    return jsonError(
      error instanceof Error ? error.message : "Database query failed",
      503,
    )
  }
}

/** Ops logs an SOS for a driver who phoned. It starts as "new" and alerts everyone, like one from the app. */
export async function POST(req: Request) {
  const auth = await requireOpsPermissionAccess("safety")
  if (auth.error) return auth.error
  const { access } = auth

  // Counted per person, and high enough for one busy night on the phone.
  const limited = await checkRateLimit(req, "sos-log", { limit: 20, windowSeconds: 300, identifier: access.userId })
  if (limited) return limited

  const parsed = await parseJsonBody(req, safetyIncidentLogSchema)
  if ("error" in parsed) return parsed.error
  const data = parsed.data

  const logged = (incident: SafetyIncident, status: number) => NextResponse.json(toOpsIncident(incident, 0), { status })
  // The run that saved it may have died before it set the timers.
  const again = async (incident: SafetyIncident) => {
    await ensureTimers(incident)
    return logged(incident, 200)
  }
  const alreadyLogged = () => prisma.safetyIncident.findUnique({ where: { client_request_id: data.client_request_id } })

  try {
    // First: a second try after a lost answer must find its own report, not be told the driver already has one.
    const earlier = await alreadyLogged()
    if (earlier) return again(earlier)

    const profile = data.driver_profile_id
      ? await prisma.driverProfile.findUnique({
          where: { id: data.driver_profile_id },
          select: { clerk_user_id: true, full_name: true, phone: true },
        })
      : null
    if (data.driver_profile_id && !profile) return jsonError("We couldn't find that driver. Search again, or type their name and number.", 404)

    // What was typed wins: they may be calling from someone else's phone.
    const phone = data.driver_phone || profile?.phone || null

    if (!data.confirmed) {
      const open = await prisma.safetyIncident.findMany({
        where: { status: { notIn: [...SAFETY_TERMINAL_STATUSES] } },
        orderBy: { created_at: "desc" },
      })
      const digits = phone ? phoneDigits(phone) : ""
      const theirs = open.find(
        (i) =>
          (profile && i.driver_clerk_user_id === profile.clerk_user_id) ||
          (digits.length >= 7 && i.driver_phone && phoneDigits(i.driver_phone) === digits),
      )
      // The other half of a double tap, saved a moment ago.
      if (theirs?.client_request_id === data.client_request_id) return again(theirs)
      if (theirs) {
        return NextResponse.json(
          { error: `This driver already has an open report, SOS #${theirs.id}.`, open_incident_id: theirs.id },
          { status: 409 },
        )
      }
    }

    const incident = await createIncident(
      {
        driver_clerk_user_id: profile?.clerk_user_id ?? null,
        driver_name: data.driver_name || profile?.full_name || null,
        driver_phone: phone,
        type: data.type,
        description: data.description || null,
        reported_place: data.reported_place || null,
        logged_by_clerk_id: access.userId,
        logged_by_name: [access.user.firstName, access.user.lastName].filter(Boolean).join(" ") || access.email,
        client_request_id: data.client_request_id,
      },
      (filed) =>
        auditFromOpsUser(access, {
          action: "create",
          entity_type: "safety_incident",
          entity_id: filed.id,
          summary: `Logged SOS #${filed.id} (${filed.type}) for a driver who phoned`,
        }),
    )
    return logged(incident, 201)
  } catch (error) {
    // Two taps at the same moment: the first one filed it and sent the alerts.
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
      const first = await alreadyLogged().catch(() => null)
      if (first) return again(first)
    }
    console.error("[sos] Failed to log an SOS:", error)
    return jsonError("This SOS was not saved. Try again.", 500)
  }
}
