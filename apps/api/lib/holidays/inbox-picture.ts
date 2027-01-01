import { nairobiDay, renderAnnouncementTemplate, toDayIso, type NotificationAudience } from "@workspace/ops-contracts"

import { prisma } from "@/lib/prisma"
import { dayDate } from "@/lib/reports/period"

type InboxRow = { type: string; title: string; body: string; created_at: Date }
type Picture = { image_url: string | null; image_alt: string | null }

const NONE: Picture = { image_url: null, image_alt: null }

// Stand-ins for a name. They can't be typed, and tidying leaves them alone.
const FIRST = "\u0001"
const ORG = "\u0002"
/** Whether `text` is `template` with names, or nothing, in its placeholders. Rendered as the send did, so tidied the same. */
const filledFrom = (template: string, text: string) =>
  ["", FIRST].some((firstName) =>
    ["", ORG].some((orgName) => {
      const fixed = renderAnnouncementTemplate(template, { firstName, orgName }).replace(/[.*+?^${}()|[\]\\]/g, "\\$&")
      return new RegExp(`^${fixed.replaceAll(FIRST, "[^]+").replaceAll(ORG, "[^]+")}$`).test(text)
    }),
  )

/** The one this row came from. The title with the most fixed words wins, and a tie is nobody's. */
function sentAs<T extends { title: string; body: string }>(row: InboxRow, sent: T[]): T | undefined {
  if (sent.length <= 1) return sent[0]
  const fixedLength = (message: T) => renderAnnouncementTemplate(message.title).length
  const [best, next] = sent
    .filter((message) => filledFrom(message.title, row.title) && filledFrom(message.body, row.body))
    .sort((a, b) => fixedLength(b) - fixedLength(a))
  return best && next && fixedLength(next) === fixedLength(best) ? undefined : best
}

/**
 * Gives inbox rows their picture. Only holiday greetings have one, and the rows don't hold it: it is found by the day
 * it went out, and by its words when two went out on one day. No picture when that isn't clear.
 */
export async function withGreetingPicture<T extends InboxRow>(audience: NotificationAudience, rows: T[]): Promise<(T & Picture)[]> {
  const dayOf = (row: InboxRow) => nairobiDay(row.created_at)
  const days = new Set(rows.filter((row) => row.type === "holiday_greeting").map(dayOf))
  if (days.size === 0) return rows.map((row) => ({ ...row, ...NONE }))
  const greetings = await prisma.holidayGreeting.findMany({
    where: { date: { in: [...days].map(dayDate) }, audiences: { has: audience }, broadcast_id: { not: null } },
    select: { date: true, broadcast: { select: { title: true, body: true, image_url: true, image_alt: true } } },
  })
  return rows.map((row) => {
    const mine = row.type === "holiday_greeting" ? sentAs(row, greetings.flatMap((g) => (toDayIso(g.date) === dayOf(row) ? g.broadcast! : []))) : undefined
    return { ...row, image_url: mine?.image_url ?? null, image_alt: mine?.image_alt ?? null }
  })
}
