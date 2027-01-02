import { nairobiDay } from "./analytics"
import type { CampaignBoardDto } from "./types"

const DAY_MS = 86_400_000

/**
 * What the board's columns don't say by themselves, on ops web and the phone. A column holds only its newest 50, so a
 * figure from a fuller one ends in "+": there are at least that many.
 */
export function campaignQueueFigures(
  board: CampaignBoardDto,
  now: Date,
): { /** "4d", or a dash when the queue is clear. */ oldest: string; unfunded: string; starting: string; ending: string } {
  const column = (stage: string) => {
    const found = board.columns.find((c) => c.stage === stage)
    return { items: found?.items ?? [], more: found && found.total > found.items.length ? "+" : "" }
  }
  const today = Date.parse(nairobiDay(now))
  const thisWeek = (day: string | null) => day !== null && Date.parse(day) >= today && Date.parse(day) < today + 7 * DAY_MS
  const queue = column("in_review")
  const scheduled = column("scheduled")
  const live = column("live")
  const waits = queue.items.flatMap((i) => (i.submitted_at ? [Math.floor((now.getTime() - Date.parse(i.submitted_at)) / DAY_MS)] : []))
  return {
    oldest: waits.length ? `${Math.max(0, ...waits)}d${queue.more}` : "—",
    unfunded: `${scheduled.items.filter((i) => !i.funded_at).length}${scheduled.more}`,
    starting: `${scheduled.items.filter((i) => thisWeek(i.starts_on)).length}${scheduled.more}`,
    ending: `${live.items.filter((i) => thisWeek(i.ends_on)).length}${live.more}`,
  }
}
