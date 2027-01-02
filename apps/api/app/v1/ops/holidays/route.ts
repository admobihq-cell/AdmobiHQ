import { Prisma } from "@prisma/client"
import { NextResponse } from "next/server"

import { holidayCreateSchema, nairobiDay, type HolidayListDto } from "@workspace/ops-contracts"

import { jsonError, parseJsonBody, requireOpsPermissionAccess } from "@/lib/api-utils"
import { auditFromOpsUser } from "@/lib/audit"
import { alreadyYearly, freeHolidayKey, HOLIDAY_FLAG, holidayDto, holidaysToAdd, inboxOnly, lastPlannedDay, loadHolidays, planHolidays, sameHolidayNear, toHolidayDto } from "@/lib/holidays/holidays"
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
    const day = { date: dayDate(date), year: Number(date.slice(0, 4)) }
    // Chosen before the checks below, or of two presses at once the second could pass them and get another key.
    const holiday_key = await freeHolidayKey(input.name, date)
    const same = (await sameHolidayNear(input.name, date)) ?? (input.repeats_yearly ? await alreadyYearly({ ...day, holiday_key, name: input.name }) : null)
    if (same) return jsonError(same, 409)

    const picture = await pictureForMessage(input.image_url)
    if (!picture) return jsonError(NOT_OUR_PICTURE, 400)

    const row = await prisma.holidayGreeting.create({
      data: { ...input, ...picture, ...day, holiday_key, updated_by_email: auth.access.email },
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
      return jsonError("A holiday with that name was added at the same moment. Look at the list before you add it again.", 409)
    }
    console.error("[ops/holidays POST]", error)
    return jsonError("Failed to add the holiday", 500)
  }
}
