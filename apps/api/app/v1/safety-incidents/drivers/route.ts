import { NextResponse } from "next/server"

import { SAFETY_TERMINAL_STATUSES, type SosDriverMatchDto } from "@workspace/ops-contracts"

import { requireOpsPermissionAccess } from "@/lib/api-utils"
import { prisma } from "@/lib/prisma"
import { phoneDigits } from "@/lib/safety/safety-incident"

const MAX_MATCHES = 10

/** Finds a driver while they are on the phone. Name and number only: `safety` doesn't open the driver lists. */
export async function GET(req: Request) {
  const auth = await requireOpsPermissionAccess("safety")
  if (auth.error) return auth.error

  const q = (new URL(req.url).searchParams.get("q") ?? "").trim().slice(0, 120)
  if (q.length < 2) return NextResponse.json({ items: [] })

  // Numbers are stored as typed (+254…, 07…, with spaces), so compare the digits.
  const digits = /[a-z]/i.test(q) ? "" : phoneDigits(q)
  const byPhone =
    digits.length >= 3
      ? await prisma.$queryRaw<{ id: number }[]>`
          SELECT id FROM driver_profiles
          WHERE regexp_replace(phone, '[^0-9]', '', 'g') LIKE ${`%${digits}%`}
          ORDER BY full_name LIMIT ${MAX_MATCHES}`
      : []

  const drivers = await prisma.driverProfile.findMany({
    where: { OR: [{ full_name: { contains: q, mode: "insensitive" } }, { id: { in: byPhone.map((row) => row.id) } }] },
    select: { id: true, clerk_user_id: true, full_name: true, phone: true },
    orderBy: { full_name: "asc" },
    take: MAX_MATCHES,
  })
  const open = drivers.length
    ? await prisma.safetyIncident.findMany({
        where: { driver_clerk_user_id: { in: drivers.map((d) => d.clerk_user_id) }, status: { notIn: [...SAFETY_TERMINAL_STATUSES] } },
        select: { id: true, driver_clerk_user_id: true },
        orderBy: { created_at: "asc" },
      })
    : []
  // The newest one, when there are several.
  const openId = new Map(open.map((i) => [i.driver_clerk_user_id, i.id]))

  return NextResponse.json({
    items: drivers.map(
      (d): SosDriverMatchDto => ({ driver_profile_id: d.id, name: d.full_name, phone: d.phone, open_incident_id: openId.get(d.clerk_user_id) ?? null }),
    ),
  })
}
