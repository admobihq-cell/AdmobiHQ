import { Prisma } from "@prisma/client"
import { NextResponse } from "next/server"

import { customHolidayKey, holidayCreateSchema, HOLIDAYS, nairobiDay, slugifyForFilename, toDayIso, type HolidayListDto } from "@workspace/ops-contracts"

import { jsonError, parseJsonBody, requireOpsPermissionAccess } from "@/lib/api-utils"
import { auditFromOpsUser } from "@/lib/audit"
import { HOLIDAY_FLAG, holidayDto, inboxOnly, lastPlannedDay, loadHolidays, planHolidays, toHolidayDto } from "@/lib/holidays/holidays"
import { flagLaunchedAt } from "@/lib/platform-flags"
import { prisma } from "@/lib/prisma"
import { addDays, dayDate } from "@/lib/reports/period"

export async function GET() {
  const auth = await requireOpsPermissionAccess("announcements")
  if (auth.error) return auth.error

  try {
    const today = nairobiDay(new Date())
    await planHolidays(today)
    const rows = await loadHolidays(today)
    const quiet = inboxOnly(rows, today)
    const body: HolidayListDto = { items: rows.map((row) => toHolidayDto(row, today, quiet)), greetings_on: (await flagLaunchedAt(HOLIDAY_FLAG)) !== null }
    return NextResponse.json(body)
  } catch (error) {
    console.error("[ops/holidays GET]", error)
    return jsonError("Failed to load holidays", 500)
  }
}

/** A holiday ops adds goes out on its date, this once. */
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
    // Anyone could add Christmas by hand, and everybody would be greeted twice.
    const near = await prisma.holidayGreeting.findMany({
      where: { status: { not: "skipped" }, date: { gte: dayDate(addDays(date, -1)), lte: dayDate(addDays(date, 1)) } },
    })
    const names = (row: (typeof near)[number]) => [row.name, HOLIDAYS[row.holiday_key as keyof typeof HOLIDAYS]?.name ?? ""].map((name) => slugifyForFilename(name))
    const same = near.find((row) => slugifyForFilename(input.name) !== "" && names(row).includes(slugifyForFilename(input.name)))
    if (same) return jsonError(`${same.name} is already on the list, on ${toDayIso(same.date)}.`, 409)

    const row = await prisma.holidayGreeting.create({
      data: { ...input, date: dayDate(date), holiday_key: customHolidayKey(input.name), year: Number(date.slice(0, 4)), updated_by_email: auth.access.email },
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
