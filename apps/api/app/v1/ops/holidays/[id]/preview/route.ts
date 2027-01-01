import { NextResponse } from "next/server"

import { nairobiDay, type HolidayPreviewDto } from "@workspace/ops-contracts"

import { jsonError, parseId, requireOpsPermissionAccess } from "@/lib/api-utils"
import { holidayDto } from "@/lib/holidays/holidays"
import { greetingPeople } from "@/lib/holidays/people"
import { previewEmail } from "@/lib/holidays/send-greetings"
import { canUnsubscribe } from "@/lib/notifications/unsubscribe"

// It looks everyone up, to count a person with two accounts once.
export const maxDuration = 60

export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requireOpsPermissionAccess("announcements")
  if (auth.error) return auth.error

  const id = parseId((await params).id)
  if (!id) return jsonError("Invalid holiday id", 400)

  try {
    const holiday = await holidayDto(id, nairobiDay(new Date()))
    if (!holiday) return jsonError("Holiday not found", 404)
    const channels = holiday.inbox_only_for ? (["in_app"] as const) : holiday.channels
    const { people } = await greetingPeople(holiday.audiences, [...channels])
    const count = (audience: "customer" | "driver") => people.filter((p) => p.audience === audience).length
    const emails = channels.some((channel) => channel === "email")
    const body: HolidayPreviewDto = {
      people: { customer: count("customer"), driver: count("driver") },
      email_html: emails ? await previewEmail(holiday) : null,
      emails_held: emails && !canUnsubscribe(),
    }
    return NextResponse.json(body)
  } catch (error) {
    console.error("[ops/holidays/preview]", error)
    return jsonError("Failed to preview the greeting", 500)
  }
}
