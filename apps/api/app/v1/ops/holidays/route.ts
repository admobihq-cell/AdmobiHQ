import { Prisma } from "@prisma/client"
import { NextResponse } from "next/server"

import { customHolidayKey, holidayCreateSchema, nairobiDay, toDayIso, type HolidayListDto } from "@workspace/ops-contracts"

import { jsonError, parseJsonBody, requireOpsPermissionAccess } from "@/lib/api-utils"
import { auditFromOpsUser } from "@/lib/audit"
import { HOLIDAY_FLAG, holidayDto, holidaysToAdd, inboxOnly, lastPlannedDay, loadHolidays, planHolidays, sameHolidayNear, toHolidayDto } from "@/lib/holidays/holidays"
import { NOT_OUR_PICTURE, pictureForMessage } from "@/lib/ops-media/pictures"
import { flagLaunchedAt } from "@/lib/platform-flags"
import { prisma } from "@/lib/prisma"
import { dayDate } from "@/lib/reports/period"

export async function GET() {
  const auth = await requireOpsPermissionAccess("announcements")
  if (auth.error) return auth.error

  try {
    const today = nairobiDay(new Date())
    await planHolidays(today)
    const rows = await loadHolidays(today)
    const quiet = inboxOnly(rows, today)
    const body: HolidayListDto = {
      items: rows.map((row) => toHolidayDto(row, today, quiet)),
      greetings_on: (await flagLaunchedAt(HOLIDAY_FLAG)) !== null,
      to_add: holidaysToAdd(rows, today),
    }
    return NextResponse.json(body)
  } catch (error) {
    console.error("[ops/holidays GET]", error)
    return jsonError("Failed to load holidays", 500)
  }
}

/** A holiday ops adds goes out on its date, this once or every year. */
export async function POST(req: Request) {
  const auth = await requireOpsPermissionAccess("announcements")
  if (auth.error) return auth.error

  const parsed = await parseJsonBody(req, holidayCreateSchema)
  if ("error" in parsed) return parsed.error
  const { date, ...input } = parsed.data

  const today = nairobiDay(new Date())
  // Today's run may be over, and nothing is sent late.
  if (date <= today || date > lastPlannedDay(today)) return jsonError("Choose a day from tomorrow to 12 months ahead.", 400)

  try {
    const same = await sameHolidayNear(input.name, date)
    if (same) return jsonError(`${same.name} is already on the list, on ${toDayIso(same.date)}.`, 409)

    const picture = await pictureForMessage(input.image_url)
    if (!picture) return jsonError(NOT_OUR_PICTURE, 400)

    // Rows with one key are one holiday over the years, and the latest decides whether it comes back. So one for this
    // year only never shares a key with one that repeats.
    const key = customHolidayKey(input.name)
    const other = await prisma.holidayGreeting.findFirst({ where: { holiday_key: key, repeats_yearly: !input.repeats_yearly }, select: { id: true } })

    const row = await prisma.holidayGreeting.create({
      data: { ...input, ...picture, date: dayDate(date), holiday_key: other ? `${key}_${date}` : key, year: Number(date.slice(0, 4)), updated_by_email: auth.access.email },
    })
    await auditFromOpsUser(auth.access, {
      action: "create",
      entity_type: "holiday_greeting",
      entity_id: row.id,
      summary: `Added the holiday "${row.name}" on ${date}`,
    })
    return NextResponse.json(await holidayDto(row.id, today), { status: 201 })
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
      return jsonError(`You've already added a holiday with that name in ${date.slice(0, 4)}. Choose another name.`, 409)
    }
    console.error("[ops/holidays POST]", error)
    return jsonError("Failed to add the holiday", 500)
  }
}
