import { PrismaPg } from "@prisma/adapter-pg"
import { PrismaClient } from "@prisma/client"
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest"

import { nairobiDay, toDayIso } from "@workspace/ops-contracts"

import { testDatabaseUrl } from "@/lib/test-database-url"

let orgId = 0
vi.mock("@/lib/api-utils", async () => ({
  ...(await vi.importActual<typeof import("@/lib/api-utils")>("@/lib/api-utils")),
  requireCustomerPermissionAccess: vi.fn(async () => ({ access: { userId: "user_slots", orgId } })),
  requireOpsPermissionAccess: vi.fn(async () => ({ access: { userId: "user_ops", email: "ops@x.co" } })),
}))
const verifyTransaction = vi.fn()
const initializeTransaction = vi.fn()
vi.mock("@/lib/payments/paystack", async () => ({
  ...(await vi.importActual<typeof import("@/lib/payments/paystack")>("@/lib/payments/paystack")),
  verifyTransaction: (...a: unknown[]) => verifyTransaction(...a),
  initializeTransaction: (...a: unknown[]) => initializeTransaction(...a),
}))
vi.mock("@/lib/customer/customer-clerk", () => ({ getCustomerEmail: async () => "payer@x.co" }))
vi.mock("@/lib/payments/money-notify", () => ({
  notifyPaymentReceived: vi.fn(async () => undefined),
  notifyPaymentNotApplied: vi.fn(async () => undefined),
  notifyPaymentFailed: vi.fn(async () => undefined),
  notifyPaymentMismatch: vi.fn(async () => undefined),
}))
vi.mock("@/lib/campaigns/submit-campaign", async () => ({
  ...(await vi.importActual<typeof import("@/lib/campaigns/submit-campaign")>("@/lib/campaigns/submit-campaign")),
  announceCampaignSubmitted: vi.fn(async () => undefined),
}))
vi.mock("@/lib/campaigns/campaign-store", async () => ({
  ...(await vi.importActual<typeof import("@/lib/campaigns/campaign-store")>("@/lib/campaigns/campaign-store")),
  missingCampaignCreatives: () => [],
  // The bare campaigns here have no artwork.
  isReadyToSubmit: async () => true,
}))

import { POST as checkout } from "@/app/v1/customer/campaigns/[id]/checkout/route"
import { POST as submit } from "@/app/v1/customer/campaigns/[id]/submit/route"
import { GET as slots } from "@/app/v1/customer/slots/route"
import { GET as calendar } from "@/app/v1/ops/campaign-calendar/route"
import { markCampaignSubmitted } from "@/lib/campaigns/submit-campaign"
import { notifyPaymentNotApplied } from "@/lib/payments/money-notify"
import { refreshPayment } from "@/lib/payments/start-checkout"
import { fundAndBook, settlePayment } from "@/lib/payments/settle-payment"
import { bookApproved, bookSlots, loadCells, lockCampaign } from "./slot-store"

const databaseUrl = testDatabaseUrl()
/** One area and period, far in the future, restored afterwards. */
const MARKET = "Karen"
const DAYPART = "night"
const DAY_MS = 86_400_000
const day = (n: number) => new Date(`${nairobiDay(new Date(Date.now() + n * DAY_MS))}T00:00:00Z`)

describe.skipIf(!databaseUrl)("slot bookings", { timeout: 60_000 }, () => {
  // Two separate connections: on one, "concurrent" transactions would queue and the race test would
  // pass with no lock at all.
  const a = new PrismaClient({ adapter: new PrismaPg({ connectionString: databaseUrl }) })
  const b = new PrismaClient({ adapter: new PrismaPg({ connectionString: databaseUrl }) })
  const tag = `slots-test-${Date.now()}`
  let otherOrgId = 0
  let before: Awaited<ReturnType<typeof a.areaCapacity.findUnique>> = null

  // 1 hour = 210 units a day. Karen, 15 s = KES 20.80 a play.
  const PRICE = 20.8
  const FULL_DAY_KES = 210 * PRICE

  const campaign = (over: object = {}) =>
    a.campaign.create({
      data: {
        clerk_user_id: tag, org_id: orgId, name: tag, market: MARKET, format: "taxi_top", dayparts: DAYPART,
        slot_seconds: 15, budget_kes: FULL_DAY_KES, starts_on: day(400), ends_on: day(400), status: "draft", ...over,
      },
    })
  const credit = (id: number, amount: number) =>
    a.walletTransaction.create({
      data: { org_id: id, kind: "top_up", amount_kes: amount, provider: "manual", description: tag, occurred_at: new Date() },
    })
  const free = async (offset = 400) => {
    const iso = toDayIso(day(offset))
    const [cell] = await loadCells(a, { markets: [MARKET], dayparts: [DAYPART], from: iso, to: iso })
    return cell!.freeUnits
  }
  const post = (route: typeof submit, id: number) =>
    route(new Request("http://localhost", { method: "POST" }), { params: Promise.resolve({ id: String(id) }) })
  const reload = (id: number) => a.campaign.findUniqueOrThrow({ where: { id } })
  const payment = async (campaignId: number, amount: number) => {
    const reference = `adm-pay-${tag.slice(-6)}-${campaignId}`
    await a.payment.create({ data: { org_id: orgId, campaign_id: campaignId, reference, amount_kes: amount, created_by: "u" } })
    verifyTransaction.mockResolvedValue({
      id: Date.now(), status: "success", reference, amount: Math.round(amount * 100), currency: "KES", channel: "card",
      fees: 0, paid_at: new Date().toISOString(), gateway_response: "Approved",
    })
    return reference
  }
  const wipe = async () => {
    const where = { org_id: { in: [orgId, otherOrgId] } }
    await a.invoice.deleteMany({ where })
    await a.payment.deleteMany({ where })
    await a.walletTransaction.deleteMany({ where })
    await a.campaign.deleteMany({ where: { clerk_user_id: tag } })
  }

  beforeAll(async () => {
    process.env.PAYSTACK_CALLBACK_URL = "https://app.test/return"
    before = await a.areaCapacity.findUnique({ where: { market_daypart: { market: MARKET, daypart: DAYPART } } })
    orgId = (await a.advertiserOrg.create({ data: { name: tag } })).id
    otherOrgId = (await a.advertiserOrg.create({ data: { name: `${tag} other` } })).id
  }, 60_000)

  beforeEach(async () => {
    vi.clearAllMocks()
    initializeTransaction.mockResolvedValue({ authorizationUrl: "https://pay.test/x", accessCode: "x" })
    await wipe()
    await a.areaCapacity.upsert({
      where: { market_daypart: { market: MARKET, daypart: DAYPART } },
      create: { market: MARKET, daypart: DAYPART, screen_hours: 1 },
      update: { screen_hours: 1 },
    })
  }, 60_000)

  afterAll(async () => {
    await wipe()
    await a.advertiserOrg.deleteMany({ where: { id: { in: [orgId, otherOrgId] } } })
    const where = { market_daypart: { market: MARKET, daypart: DAYPART } }
    if (before) await a.areaCapacity.update({ where, data: { screen_hours: before.screen_hours } })
    else await a.areaCapacity.delete({ where })
    await Promise.all([a.$disconnect(), b.$disconnect()])
  }, 60_000)

  it("two organizations racing for the last space: exactly one gets it", async () => {
    await credit(orgId, 100_000)
    await credit(otherOrgId, 100_000)
    const mine = await campaign()
    const theirs = await campaign({ org_id: otherOrgId })
    const fund = (db: PrismaClient, c: { id: number; org_id: number | null }) =>
      db.$transaction(
        async (tx) => {
          const result = await fundAndBook(tx, c)
          if (result.ok) await markCampaignSubmitted(tx, c.id)
          // Keep the transaction open so the two always overlap.
          await new Promise((r) => setTimeout(r, 700))
          return result
        },
        { maxWait: 20_000, timeout: 30_000 },
      )
    const results = await Promise.all([fund(a, mine), fund(b, theirs)])
    expect(results.filter((r) => r.ok)).toHaveLength(1)
    expect(results.find((r) => !r.ok)).toMatchObject({ reason: "no_space", maxBudgetKes: 0 })
    // Only the winner was charged: the loser isn't funded.
    const funded = [await reload(mine.id), await reload(theirs.id)].filter((c) => c.funded_at)
    expect(funded).toHaveLength(1)
  })

  it("submit books the space, then refuses a budget that no longer fits and says what does", async () => {
    await credit(orgId, 100_000)
    const half = await campaign({ budget_kes: FULL_DAY_KES / 2 })
    expect((await post(submit, half.id)).status).toBe(200)
    expect(await free()).toBe(105)
    expect((await reload(half.id)).plays_booked).toBe(105)

    const tooBig = await campaign()
    const res = await post(submit, tooBig.id)
    expect(res.status).toBe(409)
    expect((await res.json()).issues.slots).toEqual({ reason: "no_space", maxBudgetKes: 105 * PRICE })
    expect(await reload(tooBig.id)).toMatchObject({ status: "draft", funded_at: null })
  })

  it("a longer ad uses more of the space", async () => {
    await credit(orgId, 100_000)
    // 30 s is KES 28.80 a play here and takes 2 slots.
    const c = await campaign({ slot_seconds: 30, budget_kes: 28.8 * 50 })
    expect((await post(submit, c.id)).status).toBe(200)
    expect(await free()).toBe(110)
  })

  it("rejecting or withdrawing frees the space with no cleanup", async () => {
    await credit(orgId, 100_000)
    const c = await campaign()
    await post(submit, c.id)
    expect(await free()).toBe(0)
    await a.campaign.update({ where: { id: c.id }, data: { status: "rejected", funded_at: null } })
    expect(await free()).toBe(210)
  })

  it("checkout holds the space, and lets it go when the payment page can't open or the hold lapses", async () => {
    const c = await campaign()
    expect((await post(checkout, c.id)).status).toBe(200)
    expect(await free()).toBe(0)
    expect((await post(checkout, (await campaign()).id)).status).toBe(409)

    await a.campaign.update({ where: { id: c.id }, data: { slots_held_until: new Date(Date.now() - 60_000) } })
    expect(await free()).toBe(210)

    initializeTransaction.mockRejectedValueOnce(new Error("down"))
    await post(checkout, (await campaign()).id)
    expect(await free()).toBe(210)
  })

  it("a payment that lands after the space went keeps the money and doesn't book", async () => {
    const c = await campaign()
    const reference = await payment(c.id, FULL_DAY_KES)
    await credit(otherOrgId, 100_000)
    const rival = await campaign({ org_id: otherOrgId })
    await a.$transaction(async (tx) => {
      expect(await fundAndBook(tx, rival)).toEqual({ ok: true })
      await markCampaignSubmitted(tx, rival.id)
    }, { timeout: 20_000 })

    expect(await settlePayment(reference)).toBe("settled")
    expect(await reload(c.id)).toMatchObject({ status: "draft", funded_at: null })
    expect(await a.walletTransaction.count({ where: { org_id: orgId, reference } })).toBe(1)
    expect(await a.invoice.count({ where: { org_id: orgId } })).toBe(1)
    expect(await a.slotBooking.count({ where: { campaign_id: c.id } })).toBe(0)
    expect(notifyPaymentNotApplied).toHaveBeenCalledWith(
      expect.objectContaining({ refusal: { reason: "no_space", maxBudgetKes: 0 } }),
    )
    // What the payment screen reads, so it never says the campaign went to review.
    expect((await refreshPayment(reference, orgId))?.campaignSubmitted).toBe(false)
  })

  it("books the dates the campaign has when paid, not the ones checkout held", async () => {
    const c = await campaign()
    const reference = await payment(c.id, FULL_DAY_KES)
    await post(checkout, c.id)
    await a.campaign.update({ where: { id: c.id }, data: { starts_on: day(401), ends_on: day(401) } })
    await settlePayment(reference)
    expect(await reload(c.id)).toMatchObject({ status: "submitted", slots_held_until: null })
    expect([await free(400), await free(401)]).toEqual([210, 0])
  })

  it("a paid campaign sent back for changes books its new dates when resubmitted", async () => {
    await credit(orgId, 100_000)
    const c = await campaign()
    await post(submit, c.id)
    await a.campaign.update({ where: { id: c.id }, data: { status: "changes_requested", starts_on: day(402), ends_on: day(402) } })
    expect((await post(submit, c.id)).status).toBe(200)
    expect([await free(400), await free(402)]).toEqual([210, 0])
  })

  it("ops can book an approved campaign, for the days it has left, even over a full area", async () => {
    await a.areaCapacity.update({
      where: { market_daypart: { market: MARKET, daypart: DAYPART } }, data: { screen_hours: 0 },
    })
    const draft = await campaign()
    expect(await bookApproved(draft.id)).toBe("not_approved")
    const c = await campaign({ status: "approved", starts_on: day(-5), ends_on: day(4), budget_kes: PRICE * 1000 })
    expect(await bookApproved(c.id)).toBeNull()
    expect((await reload(c.id)).plays_booked).toBe(500)
    expect(await a.slotBooking.count({ where: { campaign_id: c.id, day: { lt: day(0) } } })).toBe(0)
  })

  it("an area without hours is not limited, and a bike campaign takes no space", async () => {
    await a.areaCapacity.delete({ where: { market_daypart: { market: MARKET, daypart: DAYPART } } })
    const c = await campaign({ budget_kes: 5_000_000 })
    const bikes = await campaign({ format: "delivery_bike" })
    await a.$transaction(async (tx) => {
      expect(await bookSlots(tx, await lockCampaign(tx, c.id))).toBeNull()
      expect(await bookSlots(tx, await lockCampaign(tx, bikes.id))).toBeNull()
    })
    expect((await reload(c.id)).plays_booked).toBeGreaterThan(200_000)
    expect((await reload(bikes.id)).plays_booked).toBeNull()
  })

  it("refuses bikes the budget doesn't cover, at submit and at checkout", async () => {
    const c = await campaign({ format: "delivery_bike", bikes: 5, bike_sides: 1, budget_kes: 500 })
    const paying = await post(checkout, c.id)
    expect(paying.status).toBe(400)
    expect((await paying.json()).issues.slots.reason).toBe("too_small")
    await credit(orgId, 1_000_000)
    expect((await post(submit, c.id)).status).toBe(400)
    await a.campaign.update({ where: { id: c.id }, data: { budget_kes: 500_000 } })
    expect((await post(submit, c.id)).status).toBe(200)
  })

  it("tells customers only how much is free, and ops who holds it", async () => {
    await credit(orgId, 100_000)
    const mine = await campaign({ budget_kes: FULL_DAY_KES / 2 })
    const other = await campaign({ org_id: otherOrgId })
    await post(submit, mine.id)
    const iso = toDayIso(day(400))
    const ask = (extra = "") =>
      slots(new Request(`http://localhost/?market=${MARKET}&from=${iso}&to=${iso}${extra}`))
    const night = async (res: Response) =>
      (await res.json()).cells.find((c: { daypart: string }) => c.daypart === DAYPART)

    expect(await night(await ask())).toEqual({ market: MARKET, day: iso, daypart: DAYPART, freeUnits: 105 })
    expect((await night(await ask(`&campaignId=${mine.id}`))).freeUnits).toBe(210)
    expect((await ask(`&campaignId=${other.id}`)).status).toBe(404)

    const body = await (await calendar(new Request(`http://localhost/?from=${iso}&to=${iso}`))).json()
    const cell = body.fill.find((c: { market: string; daypart: string }) => c.market === MARKET && c.daypart === DAYPART)
    expect(cell).toMatchObject({ capacityUnits: 210, usedUnits: 105 })
    expect(cell.holders).toEqual([expect.objectContaining({ campaignId: mine.id, orgName: tag, plays: 105, held: false })])
    const later = await campaign({ status: "approved" })
    const now = toDayIso(day(0))
    const month = await (await calendar(new Request(`http://localhost/?from=${now}&to=${now}`))).json()
    expect(month.unbooked).toContainEqual(expect.objectContaining({ id: later.id }))
    expect(month.campaigns).not.toContainEqual(expect.objectContaining({ id: later.id }))
    expect((await calendar(new Request("http://localhost/?from=2027-01-01&to=2027-06-01"))).status).toBe(400)
  })

  it("a campaign paid after its start date starts today, with all of its budget", async () => {
    await credit(orgId, 100_000)
    const c = await campaign({ starts_on: day(-3), ends_on: day(6), budget_kes: PRICE * 100 })
    expect((await post(submit, c.id)).status).toBe(200)
    const after = await reload(c.id)
    expect(toDayIso(after.starts_on!)).toBe(toDayIso(day(0)))
    expect(after.plays_booked).toBe(100)
  })

  it("a paid campaign can be resubmitted unchanged after ops lowers the area's hours, but not made bigger", async () => {
    await credit(orgId, 100_000)
    const c = await campaign()
    await post(submit, c.id)
    await a.areaCapacity.update({ where: { market_daypart: { market: MARKET, daypart: DAYPART } }, data: { screen_hours: 0 } })
    await a.campaign.update({ where: { id: c.id }, data: { status: "changes_requested" } })
    expect((await post(submit, c.id)).status).toBe(200)
    expect(await a.slotBooking.count({ where: { campaign_id: c.id } })).toBe(1)
    await a.campaign.update({ where: { id: c.id }, data: { status: "changes_requested", starts_on: day(405), ends_on: day(405) } })
    expect((await post(submit, c.id)).status).toBe(409)
  })

  it("a second payment leaves a campaign that is already paid for alone, as credit", async () => {
    await credit(orgId, 100_000)
    const c = await campaign()
    await post(submit, c.id)
    await a.campaign.update({ where: { id: c.id }, data: { status: "changes_requested" } })
    expect(await settlePayment(await payment(c.id, 500))).toBe("settled")
    expect((await reload(c.id)).status).toBe("changes_requested")
    expect(await a.walletTransaction.count({ where: { org_id: orgId, kind: "top_up" } })).toBe(2)
  })

  it("won't submit a campaign withdrawn while it was being submitted", async () => {
    await credit(orgId, 100_000)
    const c = await campaign()
    await a.campaign.update({ where: { id: c.id }, data: { status: "cancelled" } })
    expect(await a.$transaction((tx) => fundAndBook(tx, c), { timeout: 20_000 })).toEqual({ ok: false, reason: "changed" })
  })

  it("Book space uses free space first, and does nothing the second time", async () => {
    const c = await campaign({ status: "approved", budget_kes: FULL_DAY_KES / 2 })
    expect(await bookApproved(c.id)).toBeNull()
    expect(await free()).toBe(105)
    expect(await bookApproved(c.id)).toBe("already_booked")
    expect(await free()).toBe(105)
  })

  it("won't book more than a year at once", async () => {
    const c = await campaign({ ends_on: day(900) })
    await a.$transaction(async (tx) => {
      expect(await bookSlots(tx, await lockCampaign(tx, c.id))).toMatchObject({ reason: "too_long" })
    })
  })
})
