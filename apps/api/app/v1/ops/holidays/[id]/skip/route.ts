import { NextResponse } from "next/server"

import { jsonError, requireOpsPermissionAccess } from "@/lib/api-utils"
import { auditFromOpsUser } from "@/lib/audit"
import { holidayDto } from "@/lib/holidays/holidays"
import { CHANGED_MEANWHILE, openHoliday, saveIfUnchanged } from "@/lib/holidays/open-holiday"

/** This year only. Turning the greeting off lasts until someone turns it on again. */
export async function POST(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requireOpsPermissionAccess("announcements")
  if (auth.error) return auth.error

  try {
    const found = await openHoliday(params)
    if (found.error) return found.error
    const { row, today } = found
    if (!(await saveIfUnchanged(row, { status: "skipped", updated_by_email: auth.access.email }))) return jsonError(CHANGED_MEANWHILE, 409)
    await auditFromOpsUser(auth.access, {
      action: "update",
      entity_type: "holiday_greeting",
      entity_id: row.id,
      summary: `Skipped the ${row.name} ${row.year} greeting`,
    })
    return NextResponse.json(await holidayDto(row.id, today))
  } catch (error) {
    console.error("[ops/holidays/skip]", error)
    return jsonError("Failed to skip the holiday", 500)
  }
}
