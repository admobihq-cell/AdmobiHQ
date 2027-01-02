import { randomUUID } from "node:crypto"

import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest"

import { nairobiDay, type CampaignDto, type CreativeChangeDto, type OpsCampaignDto } from "@workspace/ops-contracts"

import { testDatabaseUrl } from "@/lib/test-database-url"

/* Through the real routes and database. Sign-in, Cloudinary, email, push and live updates are faked. */

let orgId = 0
let allowed: string[] = []
const ops = { userId: "ops_art", email: "ops@admobi.test" }
vi.mock("@/lib/api-utils", async () => {
  const actual = await vi.importActual<typeof import("@/lib/api-utils")>("@/lib/api-utils")
  return {
    ...actual,
    requireCustomerPermissionAccess: vi.fn(async (permission: string) =>
      allowed.includes(permission) ? { access: { userId: "user_art", orgId } } : { error: actual.jsonError("Forbidden", 403) },
    ),
    requireOpsPermissionAccess: vi.fn(async () => ({ access: ops })),
  }
})
type Stored = import("@/lib/storage/private-media").StoredAssetDetails
const stored = new Map<string, Stored>()
const destroyed = vi.fn(async (_publicId: string) => undefined)
vi.mock("@/lib/storage/private-media", () => ({
  getPrivateAssetDetails: async (publicId: string) => stored.get(publicId) ?? null,
  destroyPrivateAsset: (publicId: string) => destroyed(publicId),
  destroyPrivateAssetConfirmed: async () => true,
  fetchPrivateAsset: async (publicId: string) => new Response(publicId),
}))
vi.mock("@/lib/customer/customer-clerk", () => ({
  customerClerkClient: { users: { getUserList: async () => ({ data: [] }) } },
  getCustomerEmail: async () => null,
  getCustomerName: async () => null,
}))
const opsAlert = vi.fn(async (_input: { type: string; title?: string }) => 0)
vi.mock("@/lib/push/ops-alerts", () => ({ notifyOpsStaffAlert: (input: { type: string; title?: string }) => opsAlert(input) }))
vi.mock("@/lib/push/expo-push", () => ({ sendExpoPushMessages: vi.fn(async () => ({ outcomes: [], invalidTokens: [] })) }))
vi.mock("@/lib/push/user-push", () => ({ notifyUserPush: vi.fn(async () => undefined) }))
vi.mock("@/lib/email/send-email", () => ({ sendEmail: vi.fn(), sendAdminEmail: vi.fn() }))
vi.mock("@/lib/realtime", () => ({ publishLive: vi.fn(async () => undefined), liveChannel: { ops: "ops", user: (id: string) => id, org: String } }))
vi.mock("@/lib/audit", () => ({ auditFromCustomerUser: vi.fn(async () => undefined), auditFromOpsUser: vi.fn(async () => undefined) }))

import { GET as opsGet } from "@/app/v1/campaigns/[id]/route"
import { PATCH as review } from "@/app/v1/campaigns/[id]/creative-changes/[changeId]/route"
import { GET as changeFile } from "@/app/v1/campaigns/[id]/creative-changes/[changeId]/file/route"
import { PATCH as reviewCampaignRoute } from "@/app/v1/campaigns/[id]/review/route"
import { GET as customerGet } from "@/app/v1/customer/campaigns/[id]/route"
import { POST as attach } from "@/app/v1/customer/campaigns/[id]/creatives/route"
import { POST as request } from "@/app/v1/customer/campaigns/[id]/creative-changes/route"
import { DELETE as cancel } from "@/app/v1/customer/campaigns/[id]/creative-changes/[changeId]/route"
import { POST as submit } from "@/app/v1/customer/campaigns/[id]/submit/route"
import { POST as withdraw } from "@/app/v1/customer/campaigns/[id]/withdraw/route"
import { GET as listMedia } from "@/app/v1/customer/media/route"
import { DELETE as deleteMedia } from "@/app/v1/customer/media/[id]/route"
import { retireOrg } from "@/lib/advertiser/advertiser-org"
import { cancelBooking } from "@/lib/bookings/booking-store"
import { closeEndedChanges } from "@/lib/campaigns/creative-changes"
import { prisma } from "@/lib/prisma"

const day = (offset: number) => new Date(`${nairobiDay(new Date(Date.now() + offset * 86_400_000))}T00:00:00Z`)
const json = (body?: unknown, method = "POST") =>
  new Request("http://localhost/x", { method, headers: { "Content-Type": "application/json" }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) })
const idp = (id: number) => ({ params: Promise.resolve({ id: String(id) }) })
const chp = (id: number, changeId: number) => ({ params: Promise.resolve({ id: String(id), changeId: String(changeId) }) })

describe.skipIf(!testDatabaseUrl())("new artwork for an approved campaign", { timeout: 60_000 }, () => {
  const tag = `art-${Date.now()}`
  let mine = 0
  let other = 0

  type Shape = { width?: number | null; height?: number | null; seconds?: number | null; org?: number }
  const TAXI = { width: 960, height: 320 }
  const BIKE = { width: 640, height: 640 }
  const asset = ({ width = 960, height = 320, seconds = null, org = mine }: Shape = {}) =>
    prisma.mediaAsset.create({
      data: {
        org_id: org, name: `${tag} file`, cloudinary_public_id: `${tag}/${randomUUID()}`, size_bytes: 10, width, height,
        ...(seconds == null ? { content_type: "image/png" } : { resource_type: "video", content_type: "video/mp4", duration_seconds: seconds }),
      },
    })
  const campaign = async (over: object = {}, art: Shape[] = [TAXI]) => {
    const files = []
    for (const shape of art) files.push(await asset(shape))
    const made = await prisma.campaign.create({
      data: {
        clerk_user_id: tag, org_id: mine, name: `${tag} c`, format: "taxi_top", market: "Karen", slot_seconds: 15, budget_kes: 1000,
        status: "approved", funded_at: new Date(), starts_on: day(-2), ends_on: day(5),
        creatives: { create: files.map((f) => ({ media_asset_id: f.id })) },
        ...over,
      },
      include: { creatives: { orderBy: { id: "asc" } } },
    })
    return { ...made, art: made.creatives[0]! }
  }
  type Made = Awaited<ReturnType<typeof campaign>>
  const ask = (c: Made, body: object) => request(json({ creativeId: c.art.id, ...body }), idp(c.id))
  const opened = async (c: Made, file?: { id: number }) => {
    const res = await ask(c, { mediaAssetId: (file ?? (await asset())).id })
    expect(res.status).toBe(201)
    return (await res.json()) as CreativeChangeDto
  }
  const decide = (c: Made, changeId: number, action: string, reason?: string) => review(json({ action, reason }, "PATCH"), chp(c.id, changeId))
  const change = (id: number) => prisma.campaignCreativeChange.findUniqueOrThrow({ where: { id } })
  const playing = async (c: Made) =>
    (await prisma.campaignCreative.findMany({ where: { campaign_id: c.id }, orderBy: { id: "asc" } })).map((x) => x.media_asset_id)
  const told = (c: Made) => prisma.customerNotification.findMany({ where: { href: `/campaigns/${c.id}` }, orderBy: { id: "asc" } })
  const suspend = (org: number) =>
    prisma.accountRestriction.create({
      data: { subject_type: "org", subject_id: String(org), kind: "suspend", reason: tag, created_by_clerk_id: "x", created_by_email: "x" },
    })
  const flag = (enabled: boolean) =>
    prisma.platformFlag.upsert({ where: { key: "artwork_changes" }, create: { key: "artwork_changes", enabled, updated_by_email: "t" }, update: { enabled } })

  beforeAll(async () => {
    mine = (await prisma.advertiserOrg.create({ data: { name: tag } })).id
    other = (await prisma.advertiserOrg.create({ data: { name: `${tag} other` } })).id
  })
  beforeEach(async () => {
    vi.clearAllMocks()
    orgId = mine
    allowed = ["campaigns:read", "campaigns:submit", "creatives:write", "media:read", "media:write"]
    await flag(true)
  })
  afterAll(async () => {
    await flag(false)
    await prisma.accountRestriction.deleteMany({ where: { reason: tag } })
    await prisma.notificationSend.deleteMany({ where: { clerk_user_id: tag } })
    await prisma.campaign.deleteMany({ where: { org: { name: { startsWith: tag } } } })
    await prisma.mediaAsset.deleteMany({ where: { org: { name: { startsWith: tag } } } })
    await prisma.customerNotification.deleteMany({ where: { org: { name: { startsWith: tag } } } })
    await prisma.advertiserOrg.deleteMany({ where: { name: { startsWith: tag } } })
  })

  it("keeps the old ad until ops marks the new one loaded", async () => {
    const c = await campaign()
    const old = c.art.media_asset_id
    const file = await asset()
    const made = await opened(c, file)
    expect(made).toMatchObject({ status: "pending", old_creative_id: c.art.id, new_file: { media_asset_id: file.id } })
    expect(opsAlert).toHaveBeenCalledWith(expect.objectContaining({ type: "campaign_submission", title: "New artwork to review" }))
    expect(await playing(c)).toEqual([old])

    expect(await (await changeFile(json(undefined, "GET"), chp(c.id, made.id))).text()).toBe(file.cloudinary_public_id)
    expect((await decide(c, made.id, "loaded")).status).toBe(409)
    expect((await decide(c, made.id, "approve")).status).toBe(200)
    expect(await playing(c)).toEqual([old])

    const res = await decide(c, made.id, "loaded")
    expect(res.status).toBe(200)
    const dto = (await res.json()) as OpsCampaignDto
    expect(dto.creatives.map((x) => x.media_asset_id)).toEqual([file.id])
    // A new id, so nobody is shown the old picture from their cache.
    expect(dto.creatives[0]!.id).not.toBe(c.art.id)
    expect(dto.creative_changes?.[0]).toMatchObject({ status: "loaded", old_creative_id: null, new_file: null, old_name: `${tag} file` })
    expect(await change(made.id)).toMatchObject({ media_asset_id: null, loaded_by_email: ops.email, reviewed_by_email: ops.email })
    expect((await changeFile(json(undefined, "GET"), chp(c.id, made.id))).status).toBe(404)
    // The next one may now be sent.
    const again = await request(json({ creativeId: dto.creatives[0]!.id, mediaAssetId: (await asset()).id }), idp(c.id))
    expect(again.status).toBe(201)
  })

  it("leaves the campaign exactly as it was after a rejection, and frees the file", async () => {
    const c = await campaign()
    const before = await prisma.campaign.findUniqueOrThrow({ where: { id: c.id }, include: { creatives: true } })
    const file = await asset()
    const made = await opened(c, file)
    expect((await decide(c, made.id, "reject")).status).toBe(400)
    expect((await decide(c, made.id, "reject", "Too much text")).status).toBe(200)
    expect(await prisma.campaign.findUniqueOrThrow({ where: { id: c.id }, include: { creatives: true } })).toEqual(before)
    const seen = (await (await customerGet(json(undefined, "GET"), idp(c.id))).json()) as CampaignDto
    expect(seen.creative_changes).toMatchObject([{ status: "rejected", review_reason: "Too much text", new_file: null }])
    expect((await deleteMedia(json(undefined, "DELETE"), idp(file.id))).status).toBe(200)
  })

  it("with the flag off refuses a new change, and lets an open one finish", async () => {
    const c = await campaign()
    const made = await opened(c)
    await flag(false)
    const refused = await ask(await campaign(), { mediaAssetId: (await asset()).id })
    expect(refused.status).toBe(409)
    expect((await refused.json()).error).toMatch(/can't be replaced right now/)
    expect((await decide(c, made.id, "approve")).status).toBe(200)
    expect((await cancel(json(undefined, "DELETE"), chp(c.id, made.id))).status).toBe(200)
  })

  it("needs creatives:write, and another organization's campaign, file or change is not found", async () => {
    const c = await campaign()
    const made = await opened(c)
    allowed = ["campaigns:read", "campaigns:write"]
    expect((await ask(c, { mediaAssetId: 1 })).status).toBe(403)
    expect((await cancel(json(undefined, "DELETE"), chp(c.id, made.id))).status).toBe(403)
    allowed = ["creatives:write"]
    const mineToo = await campaign()
    expect((await ask(mineToo, { mediaAssetId: (await asset({ org: other })).id })).status).toBe(404)
    // A change under the wrong campaign.
    expect((await cancel(json(undefined, "DELETE"), chp(mineToo.id, made.id))).status).toBe(404)
    expect((await decide(mineToo, made.id, "approve")).status).toBe(404)
    expect((await changeFile(json(undefined, "GET"), chp(mineToo.id, made.id))).status).toBe(404)
    orgId = other
    expect((await ask(c, { mediaAssetId: (await asset({ org: other })).id })).status).toBe(404)
    expect((await cancel(json(undefined, "DELETE"), chp(c.id, made.id))).status).toBe(404)
    expect((await change(made.id)).status).toBe("pending")
  })

  it("only for an approved campaign that hasn't ended", async () => {
    for (const over of [{ status: "draft" }, { status: "submitted" }, { status: "cancelled" }, { ends_on: day(-1) }]) {
      expect((await ask(await campaign(over), { mediaAssetId: (await asset()).id })).status).toBe(409)
    }
    expect((await opened(await campaign({ ends_on: day(0) }))).status).toBe("pending")
  })

  it("refuses another shape, a longer video, and a file already on it", async () => {
    const both = await campaign({ format: "both", bikes: 1 }, [TAXI, BIKE])
    // Fits the campaign, but it would leave the taxis without artwork.
    expect((await ask(both, { mediaAssetId: (await asset(BIKE)).id })).status).toBe(400)
    const unreadable = await ask(both, { mediaAssetId: (await asset({ width: null, height: null })).id })
    expect(unreadable.status).toBe(409)
    const long = await ask(both, { mediaAssetId: (await asset({ seconds: 20 })).id })
    expect(long.status).toBe(400)
    // The ad length can't change any more, so a longer one isn't suggested.
    expect((await long.json()).error).toMatch(/20 seconds.*15\. Use a shorter video\.$/)
    expect((await ask(both, { mediaAssetId: both.art.media_asset_id })).status).toBe(409)
    expect((await request(json({ creativeId: 999_999_999, mediaAssetId: (await asset()).id }), idp(both.id))).status).toBe(404)
    // A 15 second export is often a little over.
    expect((await ask(both, { mediaAssetId: (await asset({ seconds: 15.1 })).id })).status).toBe(201)
  })

  it("checks video length on normal uploads and again when it's sent for review", async () => {
    const draft = await campaign({ status: "draft", funded_at: null }, [])
    const long = await asset({ seconds: 30 })
    const put = (mediaAssetId: number, c = draft) => attach(json({ mediaAssetId }), idp(c.id))
    expect((await put(long.id)).status).toBe(400)
    await prisma.campaign.update({ where: { id: draft.id }, data: { slot_seconds: 30 } })
    expect((await put(long.id)).status).toBe(201)
    await prisma.campaign.update({ where: { id: draft.id }, data: { slot_seconds: 10 } })
    const res = await submit(json(), idp(draft.id))
    expect(res.status).toBe(400)
    expect((await res.json()).error).toMatch(/30 seconds.*10/)
    // Bikes are paid for by the day, whatever the length.
    const bikes = await campaign({ status: "draft", format: "delivery_bike" }, [])
    expect((await put((await asset({ ...BIKE, seconds: 60 })).id, bikes)).status).toBe(201)

    const uploadId = randomUUID()
    const publicId = `media/${mine}/${uploadId}`
    stored.set(publicId, { format: "mp4", sizeBytes: 9, ...TAXI, durationSeconds: 45 })
    expect((await attach(json({ uploadId, resourceType: "video" }), idp(draft.id))).status).toBe(400)
    expect(destroyed).toHaveBeenCalledWith(publicId)
  })

  it("two changes at once: one wins, and a double click never destroys the file it saved", async () => {
    const c = await campaign()
    const uploadId = randomUUID()
    const publicId = `media/${mine}/${uploadId}`
    stored.set(publicId, { format: "png", sizeBytes: 9, ...TAXI, durationSeconds: null })
    const body = { uploadId, resourceType: "image", filename: "new.png" }
    const results = await Promise.all([1, 2, 3].map(() => ask(c, body)))
    expect(results.map((r) => r.status).sort()).toEqual([201, 409, 409])
    expect(destroyed).not.toHaveBeenCalled()
    expect(await prisma.mediaAsset.count({ where: { cloudinary_public_id: publicId } })).toBe(1)

    // A different file that lost is not left behind.
    const second = randomUUID()
    stored.set(`media/${mine}/${second}`, { format: "png", sizeBytes: 9, width: 400, height: 300, durationSeconds: null })
    const fresh = await campaign()
    expect((await ask(fresh, { uploadId: second, resourceType: "image" })).status).toBe(400)
    expect(destroyed).toHaveBeenCalledWith(`media/${mine}/${second}`)
  })

  it("withdrawing while ops approves, and two reviewers at once, settle one way", async () => {
    for (let i = 0; i < 4; i++) {
      const c = await campaign()
      const made = await opened(c)
      const [away, ok] = await Promise.all([cancel(json(undefined, "DELETE"), chp(c.id, made.id)), decide(c, made.id, "approve")])
      // An approved change may still be withdrawn, so the withdrawal always stands.
      expect(away.status).toBe(200)
      expect([200, 409]).toContain(ok.status)
      expect(await change(made.id)).toMatchObject({ status: "cancelled", media_asset_id: null })
      const late = await decide(c, made.id, "loaded")
      expect(late.status).toBe(409)
      expect((await late.json()).error).toMatch(/withdrew|cancelled/i)
    }
    const c = await campaign()
    const made = await opened(c)
    const two = await Promise.all([decide(c, made.id, "approve"), decide(c, made.id, "reject", "No thanks")])
    expect(two.map((r) => r.status).sort()).toEqual([200, 409])

    const d = await campaign()
    const next = await opened(d)
    await decide(d, next.id, "approve")
    const race = await Promise.all([cancel(json(undefined, "DELETE"), chp(d.id, next.id)), decide(d, next.id, "loaded")])
    expect(race.map((r) => r.status).sort()).toEqual([200, 409])
    const end = await change(next.id)
    expect(await playing(d)).toEqual(end.status === "loaded" ? [expect.any(Number)] : [d.art.media_asset_id])
    expect((await playing(d))[0] === d.art.media_asset_id).toBe(end.status === "cancelled")
  })

  it("closes the change when the campaign stops: unapproved, withdrawn, or its booking cancelled", async () => {
    const stop: [object, (c: Made) => Promise<unknown>][] = [
      [{}, (c) => reviewCampaignRoute(json({ decision: "changes_requested", reason: "Stop" }, "PATCH"), idp(c.id))],
      [{ starts_on: day(3) }, (c) => withdraw(json(), idp(c.id))],
      [{ starts_on: day(3), booked_by_ops_id: "ops" }, (c) => cancelBooking(c.id)],
    ]
    for (const [over, end] of stop) {
      const c = await campaign(over)
      const made = await opened(c)
      await decide(c, made.id, "approve")
      await end(c)
      expect((await prisma.campaign.findUniqueOrThrow({ where: { id: c.id } })).status).not.toBe("approved")
      expect(await change(made.id)).toMatchObject({ status: "cancelled", media_asset_id: null, review_reason: expect.stringMatching(/stopped/) })
      expect((await decide(c, made.id, "loaded")).status).toBe(409)
      expect(await playing(c)).toEqual([c.art.media_asset_id])
    }
    for (let i = 0; i < 3; i++) {
      const c = await campaign()
      const made = await opened(c)
      await decide(c, made.id, "approve")
      const [, load] = await Promise.all([stop[0]![1](c), decide(c, made.id, "loaded")])
      expect((await change(made.id)).status).toBe(load.status === 200 ? "loaded" : "cancelled")
    }
  })

  it("closes the change when the flight ends, by the daily job or the next click", async () => {
    const a = await campaign()
    const b = await campaign()
    const live = await campaign()
    const [x, y, z] = [await opened(a), await opened(b), await opened(live)]
    await prisma.campaign.updateMany({ where: { id: { in: [a.id, b.id] } }, data: { ends_on: day(-1) } })
    expect((await decide(a, x.id, "approve")).status).toBe(409)
    expect((await change(x.id)).status).toBe("cancelled")
    expect(await closeEndedChanges()).toBe(1)
    expect(await closeEndedChanges()).toBe(0)
    expect(await change(y.id)).toMatchObject({ status: "cancelled", media_asset_id: null, review_reason: expect.stringMatching(/ended/) })
    expect((await change(z.id)).status).toBe("pending")
    // Each customer hears it once, whichever way it closed and however often the job runs.
    for (const c of [a, b]) {
      expect(await told(c)).toMatchObject([{ type: "campaign_artwork_closed", clerk_user_id: tag, body: expect.stringMatching(/ended before/) }])
    }
    expect(await told(live)).toEqual([])
  })

  it("doesn't tell someone who joined after the campaign ended", async () => {
    const c = await campaign()
    await opened(c)
    await prisma.campaign.update({ where: { id: c.id }, data: { ends_on: day(-2) } })
    const join = (who: string, created_at: Date) =>
      prisma.advertiserMember.create({ data: { org_id: mine, clerk_user_id: `${tag}-${who}`, is_owner: true, created_at } })
    await join("before", day(-3))
    await join("after", day(-1))
    try {
      await closeEndedChanges()
      expect((await told(c)).map((n) => n.clerk_user_id)).toEqual([`${tag}-before`])
    } finally {
      await prisma.advertiserMember.deleteMany({ where: { org_id: mine } })
      await prisma.notificationSend.deleteMany({ where: { clerk_user_id: { startsWith: tag } } })
    }
  })

  it("puts the closed change in the message about the unapproval, not in a second one", async () => {
    const c = await campaign()
    await opened(c)
    await reviewCampaignRoute(json({ decision: "changes_requested", reason: "Wrong logo." }, "PATCH"), idp(c.id))
    expect(await told(c)).toMatchObject([{ type: "campaign_changes_requested", body: expect.stringMatching(/^Wrong logo\. .*new artwork.*cancelled/) }])
    const noStop = await campaign()
    await opened(noStop)
    await reviewCampaignRoute(json({ decision: "changes_requested", reason: "Wrong logo" }, "PATCH"), idp(noStop.id))
    expect(await told(noStop)).toMatchObject([{ body: expect.stringMatching(/^Wrong logo\. The new artwork/) }])
    // The note ops wrote stays as it was.
    expect((await prisma.campaign.findUniqueOrThrow({ where: { id: c.id } })).review_reason).toBe("Wrong logo.")
    const plain = await campaign()
    await reviewCampaignRoute(json({ decision: "changes_requested", reason: "Wrong logo." }, "PATCH"), idp(plain.id))
    expect((await told(plain)).map((n) => n.body)).toEqual(["Wrong logo."])
  })

  it("warns ops when artwork they approved is withdrawn, and not before", async () => {
    const c = await campaign()
    const first = await opened(c)
    opsAlert.mockClear()
    await cancel(json(undefined, "DELETE"), chp(c.id, first.id))
    expect(opsAlert).not.toHaveBeenCalled()
    const second = await opened(c)
    await decide(c, second.id, "approve")
    opsAlert.mockClear()
    await cancel(json(undefined, "DELETE"), chp(c.id, second.id))
    expect(opsAlert).toHaveBeenCalledTimes(1)
    expect(opsAlert).toHaveBeenCalledWith(expect.objectContaining({ type: "campaign_submission", entityId: c.id, title: expect.stringMatching(/withdrawn/) }))
  })

  it("a suspended organization can't ask, and its new artwork can't be approved", async () => {
    const c = await campaign()
    const made = await opened(c)
    const waiting = await campaign()
    const block = await suspend(mine)
    const res = await ask(waiting, { mediaAssetId: (await asset()).id })
    expect(res.status).toBe(403)
    expect((await res.json()).code).toBe("account_restricted")
    expect((await decide(c, made.id, "approve")).status).toBe(409)
    expect((await change(made.id)).status).toBe("pending")
    await prisma.accountRestriction.delete({ where: { id: block.id } })
    expect((await decide(c, made.id, "approve")).status).toBe(200)
  })

  it("never deletes a file that a campaign or an open change uses", async () => {
    const past = await campaign({ ends_on: day(-3), starts_on: day(-9) })
    expect((await deleteMedia(json(undefined, "DELETE"), idp(past.art.media_asset_id))).status).toBe(409)

    const c = await campaign()
    const file = await asset()
    const made = await opened(c, file)
    const unused = async () =>
      ((await (await listMedia(new Request("http://localhost/x?usage=unused&pageSize=100"))).json()).items as { id: number }[]).map((i) => i.id)
    for (const action of ["pending", "approve"]) {
      if (action === "approve") await decide(c, made.id, action)
      const res = await deleteMedia(json(undefined, "DELETE"), idp(file.id))
      expect(res.status).toBe(409)
      expect((await res.json()).issues.campaigns).toEqual([{ id: c.id, name: c.name }])
      expect((await deleteMedia(json(undefined, "DELETE"), idp(c.art.media_asset_id))).status).toBe(409)
      expect(await unused()).not.toContain(file.id)
    }
    const elsewhere = await campaign({ name: `${tag} uses it`, creatives: { create: { media_asset_id: file.id } } }, [])
    const { error } = await (await deleteMedia(json(undefined, "DELETE"), idp(file.id))).json()
    expect(error).toContain(`is used by "${elsewhere.name}". Remove it from that campaign first.`)
    expect(error).toContain(`waiting to go on "${c.name}". Cancel that artwork change first.`)
    await decide(c, made.id, "loaded")
    expect((await deleteMedia(json(undefined, "DELETE"), idp(file.id))).status).toBe(409)
    expect(destroyed).not.toHaveBeenCalled()
    expect(await unused()).toContain(c.art.media_asset_id)
  })

  it("deleting the organization closes its changes, report links and recipients, and only then its unused files", async () => {
    const org = (await prisma.advertiserOrg.create({ data: { name: `${tag} doomed` } })).id
    const used = await asset({ org })
    const c = await prisma.campaign.create({
      data: { org_id: org, name: tag, status: "approved", ends_on: day(5), creatives: { create: { media_asset_id: used.id } } },
      include: { creatives: true },
    })
    const waiting = await asset({ org })
    orgId = org
    const res = await request(json({ creativeId: c.creatives[0]!.id, mediaAssetId: waiting.id }), idp(c.id))
    const made = (await res.json()) as CreativeChangeDto
    const link = await prisma.reportShareLink.create({
      data: { campaign_id: c.id, org_id: org, token_hash: randomUUID(), created_by: "x", expires_at: day(30) },
    })
    await prisma.orgReportRecipient.create({ data: { org_id: org, clerk_user_id: "x", kind: "monthly" } })

    await retireOrg(org)
    expect(await change(made.id)).toMatchObject({ status: "cancelled", media_asset_id: null })
    expect(destroyed.mock.calls).toEqual([[waiting.cloudinary_public_id]])
    expect(await prisma.mediaAsset.count({ where: { id: used.id } })).toBe(1)
    expect((await prisma.reportShareLink.findUniqueOrThrow({ where: { id: link.id } })).revoked_at).not.toBeNull()
    expect(await prisma.orgReportRecipient.count({ where: { org_id: org } })).toBe(0)
    const late = await request(json({ creativeId: c.creatives[0]!.id, mediaAssetId: used.id }), idp(c.id))
    expect(late.status).not.toBe(201)
  })

  it("shows ops, and never the customer, matching artwork and feedback", async () => {
    const first = await campaign({ ends_on: day(-3), starts_on: day(-9) })
    const same = await prisma.campaign.create({
      data: {
        org_id: mine, clerk_user_id: tag, name: `${tag} again`, status: "submitted",
        creatives: { create: { media_asset_id: first.art.media_asset_id } },
        feedback: { create: [
          { token_hash: randomUUID(), recipient_key: "a", score: 2, comment: "Slow", submitted_at: new Date(), expires_at: day(3) },
          { token_hash: randomUUID(), recipient_key: "b", expires_at: day(3) },
        ] },
      },
    })
    const view = async (id: number) => (await (await opsGet(json(undefined, "GET"), idp(id))).json()) as OpsCampaignDto
    expect(await view(same.id)).toMatchObject({ same_artwork_as: { id: first.id, name: first.name }, feedback: [{ score: 2, comment: "Slow" }] })
    expect(JSON.stringify(await view(same.id))).not.toContain("recipient_key")
    // Part of the artwork isn't the same artwork.
    await prisma.campaignCreative.create({ data: { campaign_id: same.id, media_asset_id: (await asset()).id } })
    expect((await view(same.id)).same_artwork_as).toBeNull()
    const empty = await campaign({ status: "submitted" }, [])
    expect((await view(empty.id)).same_artwork_as).toBeNull()

    const seen = await (await customerGet(json(undefined, "GET"), idp(same.id))).json()
    expect(seen).not.toHaveProperty("same_artwork_as")
    expect(seen).not.toHaveProperty("feedback")
    const c = await campaign()
    const made = await (await ask(c, { mediaAssetId: (await asset()).id })).json()
    await decide(c, made.id, "approve")
    for (const body of [made, await (await customerGet(json(undefined, "GET"), idp(c.id))).json()]) {
      expect(JSON.stringify(body)).not.toMatch(/same_artwork_as|feedback|ops@admobi\.test|requested_by|cloudinary/)
    }
  })
})
