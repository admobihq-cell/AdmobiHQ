import { Prisma } from "@prisma/client"
import { NextResponse } from "next/server"

import { holidayCreateSchema, holidayUpdateSchema, nairobiDay, toDayIso, type HolidayUpdateInput } from "@workspace/ops-contracts"

import { jsonError, parseId, parseJsonBody, requireOpsPermissionAccess } from "@/lib/api-utils"
import { auditFromOpsUser } from "@/lib/audit"
import { holidayDto, isKnown, lastPlannedDay, sameHolidayNear } from "@/lib/holidays/holidays"
import { CHANGED_MEANWHILE, openHoliday, saveIfUnchanged } from "@/lib/holidays/open-holiday"
import { prisma } from "@/lib/prisma"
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
  repeats_yearly: "every year or not",
}

/**
 * Whether a holiday ops added comes back next year. It can change after this year's has gone, when next year's may be
 * planned already. Stopping takes that one away, unless somebody has worked on it.
 */
async function setRepeats(id: number, repeats: boolean, access: Parameters<typeof auditFromOpsUser>[0]): Promise<NextResponse> {
  const today = nairobiDay(new Date())
  const row = await prisma.holidayGreeting.findUnique({ where: { id } })
  if (!row) return jsonError("Holiday not found", 404)
  if (isKnown(row.holiday_key)) return jsonError("Only a holiday your team added can stop repeating. Turn this one off instead.", 400)
  if (row.repeats_yearly !== repeats) {
    const removed = await prisma.$transaction(async (tx) => {
      await tx.holidayGreeting.update({ where: { id }, data: { repeats_yearly: repeats, updated_by_email: access.email } })
      if (repeats) return 0
      const later = { holiday_key: row.holiday_key, year: { gt: row.year } }
      const { count } = await tx.holidayGreeting.deleteMany({ where: { ...later, status: "planned", broadcast_id: null, updated_by_email: null } })
      await tx.holidayGreeting.updateMany({ where: later, data: { repeats_yearly: false } })
      return count
    })
    await auditFromOpsUser(access, {
      action: "update",
      entity_type: "holiday_greeting",
      entity_id: id,
      summary: repeats ? `Set ${row.name} to repeat every year` : `Stopped ${row.name} repeating every year${removed > 0 ? ", and removed next year's greeting" : ""}`,
      metadata: { before: { repeats_yearly: !repeats }, after: { repeats_yearly: repeats } },
    })
  }
  return NextResponse.json(await holidayDto(id, today))
}

export async function PATCH(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requireOpsPermissionAccess("announcements")
  if (auth.error) return auth.error

  const parsed = await parseJsonBody(req, holidayUpdateSchema)
  if ("error" in parsed) return parsed.error

  try {
    if (parsed.data.repeats_yearly !== undefined && Object.keys(parsed.data).length === 1) {
      const id = parseId((await params).id)
      return id ? await setRepeats(id, parsed.data.repeats_yearly, auth.access) : jsonError("Invalid holiday id", 400)
    }
    const found = await openHoliday(params)
    if (found.error) return found.error
    const { row, dto, today } = found

    const keys = (Object.keys(FIELD_NAMES) as (keyof HolidayUpdateInput)[]).filter(
      (key) => parsed.data[key] !== undefined && JSON.stringify(parsed.data[key]) !== JSON.stringify(dto[key]),
    )
    if (keys.length === 0) return NextResponse.json(dto)
    if (isKnown(row.holiday_key) && (keys.includes("name") || keys.includes("date") || keys.includes("repeats_yearly"))) {
      return jsonError("Only a holiday your team added can change its name, date or repeat.", 400)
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

    if (keys.includes("name") || keys.includes("date")) {
      const same = await sameHolidayNear(rest.name, date, row.id)
      if (same) return jsonError(`${same.name} is already on the list, on ${toDayIso(same.date)}.`, 409)
    }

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
