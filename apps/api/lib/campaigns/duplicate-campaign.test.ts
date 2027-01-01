import { randomUUID } from "node:crypto"

import { Prisma } from "@prisma/client"
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest"

import { nairobiDay, toDayIso, type CampaignCopyDto, type CampaignCopyMode } from "@workspace/ops-contracts"

import { testDatabaseUrl } from "@/lib/test-database-url"

/* Through the real route and database. Sign-in, Clerk and the audit log are faked; nothing else is reached. */

let orgId = 0
let allowed = ["campaigns:write"]
vi.mock("@/lib/api-utils", async () => {
  const actual = await vi.importActual<typeof import("@/lib/api-utils")>("@/lib/api-utils")
  return {
    ...actual,
    requireCustomerPermissionAccess: vi.fn(async (permission: string) =>
      allowed.includes(permission) ? { access: { userId: "user_copier", orgId } } : { error: actual.jsonError("Forbidden", 403) },
    ),
  }
})
vi.mock("@/lib/customer/customer-clerk", () => ({ customerClerkClient: {}, getCustomerEmail: async () => null, getCustomerName: async () => null }))
vi.mock("@/lib/audit", () => ({ auditFromCustomerUser: vi.fn(async () => undefined) }))

import { POST } from "@/app/v1/customer/campaigns/[id]/duplicate/route"
import { BookingError, createBooking, recordBookingPayment, submitBooking } from "@/lib/bookings/booking-store"
import { COPIED_FIELDS } from "@/lib/campaigns/duplicate-campaign"
import { prisma } from "@/lib/prisma"

/** Everything a copy must not take from the original. A new column has to be added here or to COPIED_FIELDS. */
const NOT_COPIED = [
  "id", "clerk_user_id", "org_id", "starts_on", "ends_on", "created_at", "updated_at",
  "status", "submitted_at", "reviewed_at", "reviewed_by_email", "review_reason", "funded_at",
  "plays_booked", "slots_held_until", "booked_by_ops_id", "booked_by_ops_email", "lead_id",
  "ops_hold_until", "hold_reminded_at", "hold_lapsed_at", "artwork_reminded_at",
  "continues_campaign_id", "continues_mode",
]

it("every campaign column is either copied on purpose or left out on purpose", () => {
  expect([...COPIED_FIELDS, ...NOT_COPIED].sort()).toEqual(Object.keys(Prisma.CampaignScalarFieldEnum).sort())
})

const iso = (offset: number) => nairobiDay(new Date(Date.now() + offset * 86_400_000))
const day = (offset: number) => new Date(`${iso(offset)}T00:00:00Z`)

describe.skipIf(!testDatabaseUrl())("copying a campaign", { timeout: 60_000 }, () => {
  const tag = `copy-${Date.now()}`
  let mine = 0
  let other = 0

  const asset = (width = 960, height = 320) =>
    prisma.mediaAsset.create({
      data: { org_id: mine, name: tag, cloudinary_public_id: `${tag}/${randomUUID()}`, content_type: "image/png", size_bytes: 1, width, height },
    })
  const campaign = async (over: object = {}) =>
    prisma.campaign.create({
      data: {
        clerk_user_id: "user_author", org_id: mine, name: tag, objective: "Awareness", market: "Karen", corridors: "Ngong Rd", format: "taxi_top",
        notes: "Evenings", budget_kes: 5000, slot_seconds: 30, dayparts: "evening", contact_name: "Amina", contact_email: "a@example.test",
        contact_phone: "0712", status: "approved", submitted_at: day(-5), reviewed_at: day(-4), reviewed_by_email: "ops@x", review_reason: "note",
        funded_at: day(-5), plays_booked: 400, slots_held_until: day(1), starts_on: day(-2), ends_on: day(5),
        booked_by_ops_id: "ops", booked_by_ops_email: "ops@x", ops_hold_until: day(1), hold_reminded_at: day(-5), hold_lapsed_at: day(-5), artwork_reminded_at: day(-5),
        creatives: { create: [{ media_asset_id: (await asset()).id, slot: "side_a" }] },
        ...over,
      },
      include: { creatives: true },
    })
  const post = (id: number, mode: CampaignCopyMode) =>
    POST(new Request("http://localhost/x", { method: "POST", body: JSON.stringify({ mode }) }), { params: Promise.resolve({ id: String(id) }) })
  const copy = async (id: number, mode: CampaignCopyMode, status = 201) => {
    const res = await post(id, mode)
    expect(res.status).toBe(status)
    return (await res.json()) as CampaignCopyDto
  }
  const row = (id: number) => prisma.campaign.findUniqueOrThrow({ where: { id }, include: { creatives: true } })
  const dates = (c: { starts_on: Date | null; ends_on: Date | null }) => [c.starts_on && toDayIso(c.starts_on), c.ends_on && toDayIso(c.ends_on)]
  const flag = (enabled: boolean) =>
    prisma.platformFlag.upsert({ where: { key: "campaign_copies" }, create: { key: "campaign_copies", enabled, updated_by_email: "t" }, update: { enabled } })

  beforeAll(async () => {
    mine = (await prisma.advertiserOrg.create({ data: { name: tag } })).id
    other = (await prisma.advertiserOrg.create({ data: { name: `${tag} other` } })).id
  })
  beforeEach(async () => {
    orgId = mine
    allowed = ["campaigns:write"]
    await flag(true)
  })
  afterAll(async () => {
    await flag(false)
    await prisma.accountRestriction.deleteMany({ where: { reason: tag } })
    const org = { name: { startsWith: tag } }
    await prisma.walletTransaction.deleteMany({ where: { org } })
    await prisma.campaign.deleteMany({ where: { org } })
    await prisma.mediaAsset.deleteMany({ where: { org } })
    await prisma.advertiserOrg.deleteMany({ where: org })
  })

  it("a duplicate takes the plan and the artwork, and nothing that happened to the original", async () => {
    const from = await campaign()
    await prisma.walletTransaction.create({
      data: { org_id: mine, campaign_id: from.id, kind: "spend", amount_kes: -100, provider: "manual", description: tag, occurred_at: new Date() },
    })
    await prisma.slotBooking.create({ data: { campaign_id: from.id, market: "Karen", day: day(1), daypart: "evening", plays: 4, units: 8 } })
    const before = await row(from.id)
    const { campaign: dto, existing } = await copy(from.id, "duplicate")
    expect(existing).toBe(false)
    const made = await row(dto.id)
    for (const field of COPIED_FIELDS) expect([field, String(made[field])]).toEqual([field, String(from[field])])
    expect(made).toMatchObject({
      org_id: mine, clerk_user_id: "user_copier", status: "draft", starts_on: null, ends_on: null, submitted_at: null, reviewed_at: null,
      reviewed_by_email: null, review_reason: null, funded_at: null, plays_booked: null, slots_held_until: null, booked_by_ops_id: null,
      booked_by_ops_email: null, lead_id: null, ops_hold_until: null, hold_reminded_at: null, hold_lapsed_at: null, artwork_reminded_at: null,
      continues_campaign_id: null, continues_mode: null,
    })
    expect(made.creatives.map((c) => [c.media_asset_id, c.slot])).toEqual(from.creatives.map((c) => [c.media_asset_id, c.slot]))
    const where = { campaign_id: made.id }
    for (const table of ["slotBooking", "walletTransaction", "payment", "invoice", "campaignDailyStat", "campaignReachStat", "reportShareLink", "campaignFeedback", "campaignCreativeChange"] as const) {
      expect([table, await (prisma[table] as unknown as { count: (a: object) => Promise<number> }).count({ where })]).toEqual([table, 0])
    }
    expect(await row(from.id)).toEqual(before)
    expect(dto).not.toHaveProperty("same_artwork_as")
    expect(dto).not.toHaveProperty("feedback")
  })

  it("an extension starts the day after the last linked campaign ends, and always links to the first", async () => {
    const root = await campaign()
    const first = (await copy(root.id, "extend")).campaign
    expect(dates(await row(first.id))).toEqual([iso(6), null])
    expect(first.continues).toEqual({ id: root.id, name: tag, status: "approved", mode: "extend" })
    expect(first.budget_kes).toBe("5000")
    // Cancelled ones and drafts don't count; one in review does.
    await campaign({ continues_campaign_id: root.id, continues_mode: "extend", status: "cancelled", ends_on: day(90) })
    await prisma.campaign.update({ where: { id: first.id }, data: { status: "approved", ends_on: day(12) } })
    await campaign({ continues_campaign_id: root.id, continues_mode: "extend", status: "submitted", starts_on: day(13), ends_on: day(20) })
    const next = (await copy(first.id, "extend")).campaign
    expect(await row(next.id)).toMatchObject({ continues_campaign_id: root.id, continues_mode: "extend", starts_on: day(21) })
  })

  it("added budget runs on the days left, starting no earlier than today, with no budget filled in", async () => {
    const live = await campaign()
    const made = await row((await copy(live.id, "add_budget")).campaign.id)
    expect(made).toMatchObject({ budget_kes: null, continues_campaign_id: live.id, continues_mode: "add_budget", status: "draft", funded_at: null })
    expect(dates(made)).toEqual([iso(0), iso(5)])
    const soon = await campaign({ starts_on: day(3) })
    expect(dates(await row((await copy(soon.id, "add_budget")).campaign.id))).toEqual([iso(3), iso(5)])
  })

  it("hands back the open draft of the same kind and flight, and never the other kind", async () => {
    const root = await campaign()
    const extend = await copy(root.id, "extend")
    const add = await copy(root.id, "add_budget")
    expect(add.campaign.id).not.toBe(extend.campaign.id)
    expect(add.existing).toBe(false)
    expect(await copy(root.id, "extend", 200)).toMatchObject({ existing: true, campaign: { id: extend.campaign.id } })
    expect(await copy(root.id, "add_budget", 200)).toMatchObject({ existing: true, campaign: { id: add.campaign.id } })

    // Adding budget to the extension is about other days than adding it to the original.
    const running = await campaign({ continues_campaign_id: root.id, continues_mode: "extend", starts_on: day(6), ends_on: day(9) })
    const onExtension = await copy(running.id, "add_budget")
    expect(onExtension.existing).toBe(false)
    expect(dates(await row(onExtension.campaign.id))).toEqual([iso(6), iso(9)])

    // An open draft is brought forward to today, never handed back with a date that has passed.
    await prisma.campaign.update({ where: { id: add.campaign.id }, data: { starts_on: day(-2) } })
    expect((await copy(root.id, "add_budget", 200)).campaign.starts_on).toBe(iso(0))

    const fresh = await campaign()
    const both = await Promise.all([post(fresh.id, "extend"), post(fresh.id, "extend"), post(fresh.id, "extend")])
    expect(both.map((r) => r.status).sort()).toEqual([200, 200, 201])
    expect(await prisma.campaign.count({ where: { continues_campaign_id: fresh.id } })).toBe(1)
  })

  it("trusts the link, not a leftover mode", async () => {
    const orphan = await campaign({ continues_mode: "extend" })
    const made = await row((await copy(orphan.id, "extend")).campaign.id)
    expect(made.continues_campaign_id).toBe(orphan.id)
  })

  it("offers Duplicate for a campaign that has ended or isn't running", async () => {
    for (const over of [{ ends_on: day(-1), starts_on: day(-9) }, { status: "cancelled" }, { status: "draft" }, { status: "submitted" }]) {
      const c = await campaign(over)
      for (const mode of ["extend", "add_budget"] as const) {
        const res = await post(c.id, mode)
        expect(res.status).toBe(409)
        expect((await res.json()).error).toMatch(/Duplicate/)
      }
      await copy(c.id, "duplicate")
    }
  })

  it("says what is missing or doesn't fit, and keeps the draft", async () => {
    const both = await campaign({ format: "both", bikes: null })
    const { campaign: made, warnings } = await copy(both.id, "duplicate")
    // Without a bike count the space and the price of the bikes are never checked.
    expect(await row(made.id)).toMatchObject({ bikes: 1, bike_sides: 1 })
    expect(warnings).toEqual([expect.stringMatching(/bikes/i), expect.stringMatching(/Delivery-bike|bike/i)])

    const market = "Kilimani"
    const key = { market_daypart: { market, daypart: "evening" } }
    const was = await prisma.areaCapacity.findUnique({ where: key })
    await prisma.areaCapacity.upsert({ where: key, create: { market, daypart: "evening", screen_hours: 0 }, update: { screen_hours: 0 } })
    try {
      const full = await campaign({ market, starts_on: day(2) })
      expect((await copy(full.id, "add_budget")).warnings).toEqual([expect.stringContaining(market)])
    } finally {
      if (was) await prisma.areaCapacity.update({ where: key, data: { screen_hours: was.screen_hours } })
      else await prisma.areaCapacity.delete({ where: key })
    }
  })

  it("copies what plays now, not artwork still waiting for review", async () => {
    const c = await campaign()
    const file = await asset()
    await prisma.campaignCreativeChange.create({
      data: { campaign_id: c.id, old_creative_id: c.creatives[0]!.id, old_name: "a", new_name: "b", media_asset_id: file.id, requested_by: "x" },
    })
    const { campaign: made, warnings } = await copy(c.id, "extend")
    expect(made.creatives.map((x) => x.media_asset_id)).toEqual([c.creatives[0]!.media_asset_id])
    expect(warnings).toEqual([expect.stringMatching(/new artwork/i)])
  })

  it("needs the flag, campaigns:write, the right organization, and one that isn't suspended", async () => {
    const c = await campaign()
    await flag(false)
    const off = await post(c.id, "duplicate")
    expect(off.status).toBe(409)
    expect((await off.json()).error).toMatch(/right now/)
    await flag(true)
    allowed = ["campaigns:read", "campaigns:submit"]
    expect((await post(c.id, "duplicate")).status).toBe(403)
    allowed = ["campaigns:write"]
    orgId = other
    expect((await post(c.id, "duplicate")).status).toBe(404)
    orgId = mine
    await prisma.accountRestriction.create({
      data: { subject_type: "org", subject_id: String(mine), kind: "suspend", reason: tag, created_by_clerk_id: "x", created_by_email: "x" },
    })
    const count = await prisma.campaign.count({ where: { org_id: mine } })
    const blocked = await post(c.id, "duplicate")
    expect(blocked.status).toBe(403)
    expect((await blocked.json()).code).toBe("account_restricted")

    // Nor can ops book for it, or send a booking of its to review.
    const booking = createBooking(
      { userId: "ops", email: "ops@x" },
      {
        orgId: mine, company: tag, contactName: "A", confirmed: true, sendLink: false, holdDays: 1, email: null, phone: null,
        brief: { name: tag, market: "Karen", format: "taxi_top", budget_kes: 5000, starts_on: iso(300), ends_on: iso(301) },
      } as unknown as Parameters<typeof createBooking>[1],
    )
    await expect(booking).rejects.toThrow(BookingError)
    await expect(booking).rejects.toThrow(/suspended/)
    const paid = await campaign({ status: "changes_requested", booked_by_ops_id: "ops" })
    await expect(submitBooking(paid.id)).rejects.toThrow(/suspended/)
    // Money that did arrive is kept as credit, and nothing is funded with it.
    const unpaid = await campaign({ status: "draft", funded_at: null, booked_by_ops_id: "ops" })
    const taken = await recordBookingPayment({ userId: "ops", email: "ops@x" }, unpaid.id, { amountKes: 90_000, method: "bank", reference: `${tag}-pay` })
    expect(taken).toMatchObject({ submitted: null, spaceProblem: expect.stringMatching(/suspended/) })
    expect(await prisma.walletTransaction.count({ where: { org_id: mine, campaign_id: unpaid.id, kind: "top_up" } })).toBe(1)
    expect(await row(unpaid.id)).toMatchObject({ status: "draft", funded_at: null })
    expect(await prisma.campaign.count({ where: { org_id: mine } })).toBe(count + 2)
  })
})
