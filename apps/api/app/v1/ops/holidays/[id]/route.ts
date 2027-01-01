import { Prisma } from "@prisma/client"
import { NextResponse } from "next/server"

import { HOLIDAY_KEYS, holidayCreateSchema, holidayUpdateSchema, type HolidayUpdateInput } from "@workspace/ops-contracts"

import { jsonError, parseJsonBody, requireOpsPermissionAccess } from "@/lib/api-utils"
import { auditFromOpsUser } from "@/lib/audit"
import { holidayDto, lastPlannedDay } from "@/lib/holidays/holidays"
import { CHANGED_MEANWHILE, openHoliday, saveIfUnchanged } from "@/lib/holidays/open-holiday"
import { dayDate } from "@/lib/reports/period"

const FIELD_NAMES: Record<keyof HolidayUpdateInput, string> = {
  name: "name",
  date: "date",
  enabled: "on or off",
  channels: "channels",
  audiences: "who gets it",
  title: "title",
  body: "message",
  email_subject: "email subject",
  email_body: "email",
}

export async function PATCH(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requireOpsPermissionAccess("announcements")
  if (auth.error) return auth.error

  const parsed = await parseJsonBody(req, holidayUpdateSchema)
  if ("error" in parsed) return parsed.error

  try {
    const found = await openHoliday(params)
    if (found.error) return found.error
    const { row, dto, today } = found

    const keys = (Object.keys(FIELD_NAMES) as (keyof HolidayUpdateInput)[]).filter(
      (key) => parsed.data[key] !== undefined && JSON.stringify(parsed.data[key]) !== JSON.stringify(dto[key]),
    )
    if (keys.length === 0) return NextResponse.json(dto)
    if ((HOLIDAY_KEYS as readonly string[]).includes(row.holiday_key) && (keys.includes("name") || keys.includes("date"))) {
      return jsonError("Only a holiday your team added can change its name or date.", 400)
    }
    const merged = holidayCreateSchema.safeParse({
      ...Object.fromEntries((Object.keys(FIELD_NAMES) as (keyof HolidayUpdateInput)[]).map((key) => [key, parsed.data[key] ?? dto[key]])),
      // Null clears an email; only leaving it out keeps what was saved.
      email_subject: parsed.data.email_subject === undefined ? dto.email_subject : parsed.data.email_subject,
      email_body: parsed.data.email_body === undefined ? dto.email_body : parsed.data.email_body,
    })
    if (!merged.success) return jsonError(merged.error.issues[0]?.message ?? "Validation failed", 400, merged.error.flatten())
    const { date, ...rest } = merged.data
    if (keys.includes("date") && (date <= today || date > lastPlannedDay(today))) return jsonError("Choose a day from tomorrow to 12 months ahead.", 400)

    const saved = await saveIfUnchanged(row, {
      ...rest,
      ...(keys.includes("date") ? { date: dayDate(date), year: Number(date.slice(0, 4)) } : {}),
      updated_by_email: auth.access.email,
    })
    if (!saved) return jsonError(CHANGED_MEANWHILE, 409)
    await auditFromOpsUser(auth.access, {
      action: "update",
      entity_type: "holiday_greeting",
      entity_id: row.id,
      summary:
        keys.length === 1 && keys[0] === "enabled"
          ? `Turned the ${row.name} ${row.year} greeting ${rest.enabled ? "on" : "off"}`
          : `Changed the ${row.name} ${row.year} greeting: ${keys.map((key) => FIELD_NAMES[key]).join(", ")}`,
      metadata: { before: Object.fromEntries(keys.map((key) => [key, dto[key]])), after: Object.fromEntries(keys.map((key) => [key, merged.data[key]])) },
    })
    return NextResponse.json(await holidayDto(row.id, today))
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") return jsonError("That holiday is already on the list for that year.", 409)
    console.error("[ops/holidays PATCH]", error)
    return jsonError("Failed to save the holiday", 500)
  }
}
