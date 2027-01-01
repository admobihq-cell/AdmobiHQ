import { after, NextResponse } from "next/server"

import { FIRST_GREETING_HOUR, formatDate, holidayConfirmSchema, nairobiHour } from "@workspace/ops-contracts"

import { jsonError, parseJsonBody, requireOpsPermissionAccess } from "@/lib/api-utils"
import { auditFromOpsUser } from "@/lib/audit"
import { HOLIDAY_FLAG, holidayDto } from "@/lib/holidays/holidays"
import { CHANGED_MEANWHILE, openHoliday, saveIfUnchanged } from "@/lib/holidays/open-holiday"
import { claimHoliday, sendConfirmedHoliday } from "@/lib/holidays/send-greetings"
import { flagLaunchedAt } from "@/lib/platform-flags"
import { dayDate } from "@/lib/reports/period"

// Confirming today sends to everyone, after the answer.
export const maxDuration = 300

export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requireOpsPermissionAccess("announcements")
  if (auth.error) return auth.error

  const parsed = await parseJsonBody(req, holidayConfirmSchema)
  if ("error" in parsed) return parsed.error
  const { date } = parsed.data

  try {
    const found = await openHoliday(params)
    if (found.error) return found.error
    const { row, dto, today } = found
    if (!dto.needs_confirmation) return jsonError("This holiday's date doesn't need confirming.", 400)
    const range = dto.confirm_range
    if (!range || date < range.min || date > range.max) {
      return jsonError(range ? `Choose a day from ${formatDate(range.min)} to ${formatDate(range.max)}.` : "This day has passed, so the greeting can't be sent.", 400)
    }

    if (!(await saveIfUnchanged(row, { date: dayDate(date), date_confirmed_at: new Date(), date_confirmed_by: auth.access.email, updated_by_email: auth.access.email }))) {
      return jsonError(CHANGED_MEANWHILE, 409)
    }
    // In the night it only saves the day, and the morning run sends it.
    const sending = date === today && nairobiHour(new Date()) >= FIRST_GREETING_HOUR && (await flagLaunchedAt(HOLIDAY_FLAG)) !== null && (await claimHoliday(row.id, today))
    // First of all, so nothing below can keep a claimed greeting from going.
    if (sending) {
      const send = () => sendConfirmedHoliday(row.id)
      try {
        after(send)
      } catch {
        // No request scope (tests).
        void send()
      }
    }
    await auditFromOpsUser(auth.access, {
      action: "update",
      entity_type: "holiday_greeting",
      entity_id: row.id,
      summary: `Confirmed ${row.name} ${row.year} on ${date}${sending ? ", which started sending its greeting" : ""}`,
      metadata: { before: { date: dto.date, confirmed: dto.date_confirmed }, after: { date, confirmed: true } },
    })
    return NextResponse.json(await holidayDto(row.id, today))
  } catch (error) {
    console.error("[ops/holidays/confirm]", error)
    return jsonError("Failed to confirm the date", 500)
  }
}
