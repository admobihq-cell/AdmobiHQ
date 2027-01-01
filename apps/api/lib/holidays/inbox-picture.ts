import { nairobiDay, toDayIso, type NotificationAudience } from "@workspace/ops-contracts"

import { prisma } from "@/lib/prisma"
import { dayDate } from "@/lib/reports/period"

type InboxRow = { type: string; title: string; created_at: Date }
type Picture = { image_url: string | null; image_alt: string | null }

const NONE: Picture = { image_url: null, image_alt: null }

/** Whether `title` is `template` with its placeholders filled in. */
const filledFrom = (template: string, title: string) => template.split(/\{\{[^{}]*\}\}/).every((part) => title.includes(part.trim()))

/**
 * Gives inbox rows their picture. Only holiday greetings have one, and the rows don't hold it: it is found by the day
 * it went out, and by its title when two went out on one day.
 */
export async function withGreetingPicture<T extends InboxRow>(audience: NotificationAudience, rows: T[]): Promise<(T & Picture)[]> {
  const dayOf = (row: InboxRow) => nairobiDay(row.created_at)
  const days = new Set(rows.filter((row) => row.type === "holiday_greeting").map(dayOf))
  if (days.size === 0) return rows.map((row) => ({ ...row, ...NONE }))
  const greetings = await prisma.holidayGreeting.findMany({
    where: { date: { in: [...days].map(dayDate) }, audiences: { has: audience }, broadcast_id: { not: null } },
    select: { date: true, broadcast: { select: { title: true, image_url: true, image_alt: true } } },
  })
  return rows.map((row) => {
    const sent = row.type === "holiday_greeting" ? greetings.filter((g) => toDayIso(g.date) === dayOf(row)) : []
    const mine = (sent.length === 1 ? sent[0] : sent.find((g) => filledFrom(g.broadcast!.title, row.title)))?.broadcast
    return { ...row, image_url: mine?.image_url ?? null, image_alt: mine?.image_alt ?? null }
  })
}
