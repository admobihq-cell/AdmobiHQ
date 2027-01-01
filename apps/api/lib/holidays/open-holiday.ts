import type { HolidayGreeting } from "@prisma/client"
import { NextResponse } from "next/server"

import { holidayIsOpen, nairobiDay, type HolidayGreetingDto } from "@workspace/ops-contracts"

import { jsonError, parseId } from "@/lib/api-utils"
import { prisma } from "@/lib/prisma"

import { holidayDto } from "./holidays"

export const CHANGED_MEANWHILE = "This greeting has just changed or started sending. Open it again to see where it stands."

/** The greeting a route is about to change, or the answer saying why it can't be changed. */
export async function openHoliday(
  params: Promise<{ id: string }>,
): Promise<{ row: HolidayGreeting; dto: HolidayGreetingDto; today: string; error?: undefined } | { error: NextResponse }> {
  const id = parseId((await params).id)
  if (!id) return { error: jsonError("Invalid holiday id", 400) }
  const today = nairobiDay(new Date())
  const [row, dto] = [await prisma.holidayGreeting.findUnique({ where: { id } }), await holidayDto(id, today)]
  if (!row || !dto) return { error: jsonError("Holiday not found", 404) }
  if (row.status === "sending" || row.status === "sent") return { error: jsonError("This greeting has already started sending, so it can't be changed.", 409) }
  if (row.status === "failed") return { error: jsonError("This greeting's day is over, and it reached nobody. Nothing is sent late.", 409) }
  if (row.status === "skipped") return { error: jsonError("This greeting is skipped this year.", 409) }
  if (!holidayIsOpen(dto, today)) return { error: jsonError("This day has passed, so the greeting can't be changed.", 409) }
  return { row, dto, today }
}

/**
 * Saves only if nothing touched the greeting since it was read, so a change can't land in the middle of sending.
 * False when something did.
 */
export async function saveIfUnchanged(row: HolidayGreeting, data: Partial<Omit<HolidayGreeting, "id">>): Promise<boolean> {
  const { count } = await prisma.holidayGreeting.updateMany({ where: { id: row.id, status: "planned", updated_at: row.updated_at }, data })
  return count > 0
}
