import type { Campaign } from "@prisma/client"

import { formatKes, nairobiDay, toDayIso } from "@workspace/ops-contracts"

import { suspendedOrgIds } from "@/lib/access/restrictions"
import { mintBookingLink } from "@/lib/bookings/booking-links"
import { alertOpsBooking, holdLabel, tellBookingContact } from "@/lib/bookings/booking-notify"
import { artworkNeeded } from "@/lib/campaigns/campaign-store"
import { closeEndedChanges } from "@/lib/campaigns/creative-changes"
import { prisma } from "@/lib/prisma"

const HOUR_MS = 3_600_000
/** Runs once a day, so this must reach past tomorrow's run. */
const REMIND_WITHIN_MS = 30 * HOUR_MS
/** Artwork needs review and loading onto screens before the first day. */
const ARTWORK_WITHIN_MS = 4 * 24 * HOUR_MS

type Stamp = "hold_reminded_at" | "hold_lapsed_at" | "artwork_reminded_at"

/** Stamps first, then tells: two runs at once can't both write to the customer. One failure doesn't stop the rest. */
async function eachOnce<T extends Campaign>(rows: T[], stamp: Stamp, now: Date, tell: (c: T) => Promise<unknown>): Promise<number> {
  let told = 0
  for (const row of rows) {
    try {
      const { count } = await prisma.campaign.updateMany({ where: { id: row.id, status: row.status, [stamp]: null }, data: { [stamp]: now } })
      if (count === 0) continue
      await tell(row)
      told += 1
    } catch (error) {
      console.error(`[booking-reminders] #${row.id} failed:`, error)
    }
  }
  return told
}

export async function runBookingReminders(now: Date = new Date()) {
  // Not a reminder, but it needs a daily run too: artwork that never made it onto the screens in time.
  const artworkChangesClosed = await closeEndedChanges(now).catch((error) => {
    console.error("[booking-reminders] closing ended artwork changes failed:", error)
    return null
  })

  // Left unstamped: they hear from us once the suspension is over, if it still matters.
  const notSuspended = { org_id: { notIn: await suspendedOrgIds() } }
  const unpaid = { booked_by_ops_id: { not: null }, status: "draft", funded_at: null, ...notSuspended }

  const reminded = await eachOnce(
    await prisma.campaign.findMany({
      where: { ...unpaid, hold_reminded_at: null, ops_hold_until: { gt: now, lte: new Date(now.getTime() + REMIND_WITHIN_MS) } },
    }),
    "hold_reminded_at",
    now,
    async (c) =>
      tellBookingContact(c, {
        title: "Your booking is about to be released",
        body: `We're keeping the space for ${c.name} until ${holdLabel(c.ops_hold_until!)}. Pay ${formatKes(Number(c.budget_kes ?? 0))} before then to keep it.`,
        cta: { label: "Pay now", href: await mintBookingLink(c.id) },
      }),
  )

  const lapsed = await eachOnce(
    await prisma.campaign.findMany({
      // The floor keeps a job that was off for weeks from writing to people about old bookings.
      where: { ...unpaid, hold_lapsed_at: null, ops_hold_until: { lte: now, gt: new Date(now.getTime() - 7 * 24 * HOUR_MS) } },
    }),
    "hold_lapsed_at",
    now,
    async (c) => {
      await alertOpsBooking(c.id, `Hold ended: ${c.name}`, `${c.contact_name ?? "The customer"} didn't pay in time, so the space is free again. Call them, or extend the hold if it still fits.`)
      if (c.contact_email && c.starts_on && toDayIso(c.starts_on) >= nairobiDay(now)) {
        await tellBookingContact(c, {
          title: "We've released your booking's space",
          body: `We kept the space for ${c.name} as long as we could. You can still pay from your booking page if the space is free.`,
          cta: { label: "Check and pay", href: await mintBookingLink(c.id) },
        })
      }
    },
  )

  const waiting = await prisma.campaign.findMany({
    where: {
      booked_by_ops_id: { not: null },
      ...notSuspended,
      status: "changes_requested",
      funded_at: { not: null },
      artwork_reminded_at: null,
      starts_on: { lte: new Date(now.getTime() + ARTWORK_WITHIN_MS) },
    },
    include: { creatives: { include: { media_asset: true } } },
  })
  const artwork = await eachOnce(
    waiting.filter((c) => artworkNeeded(c).length > 0),
    "artwork_reminded_at",
    now,
    async (c) => {
      const starts = toDayIso(c.starts_on!)
      const needed = artworkNeeded(c).join(", ")
      await alertOpsBooking(c.id, `No artwork yet: ${c.name}`, `It's paid for and starts on ${starts}, but it still needs artwork: ${needed}. Chase the customer, move the dates or refund it.`)
      if (c.contact_email) {
        await tellBookingContact(c, {
          title: "We still need your artwork",
          body: `${c.name} starts on ${starts}, and it can't run until we have your artwork. Still needed: ${needed}.`,
          cta: { label: "Add artwork", href: await mintBookingLink(c.id) },
        })
      }
    },
  )

  return { reminded, lapsed, artwork, artworkChangesClosed }
}
