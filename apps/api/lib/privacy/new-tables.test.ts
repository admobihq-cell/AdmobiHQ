import { afterAll, beforeEach, describe, expect, it, vi } from "vitest"

import { testDatabaseUrl } from "@/lib/test-database-url"

/** Deletion, export and retention for the tables of migration 20270101000000, on a real database. */

const me = vi.hoisted(() => ({ userId: "" }))
const clerk = vi.hoisted(() => ({ getUser: vi.fn(), deleteUser: vi.fn(), getUserList: vi.fn() }))
vi.mock("@/lib/api-utils", async () => ({
  ...(await vi.importActual<typeof import("@/lib/api-utils")>("@/lib/api-utils")),
  requireCustomerIdentityAccess: async () => ({ access: { userId: me.userId } }),
}))
vi.mock("@/lib/customer/customer-clerk", () => ({ customerClerkClient: { users: clerk }, getCustomerEmail: async () => null }))
vi.mock("@/lib/driver/driver-clerk", () => ({ driverClerkClient: { users: clerk }, getDriverEmail: async () => null }))
vi.mock("@/lib/rate-limit", () => ({ checkRateLimit: async () => null }))
vi.mock("@/lib/privacy/recent-verification", () => ({ requireRecentVerification: async () => null }))
vi.mock("@/lib/privacy/notify", () => ({ notifyPrivacyActivity: vi.fn() }))
vi.mock("@/lib/storage/private-media", () => ({ destroyPrivateAssetConfirmed: async () => true, destroyPrivateAsset: vi.fn() }))

import type { ClerkClient } from "@clerk/backend"

import { DELETE } from "@/app/v1/customer/privacy/account/route"
import { GET as openUnsubscribe, POST as pressUnsubscribe } from "@/app/v1/public/unsubscribe/[token]/route"
import { unsubscribeToken } from "@/lib/notifications/unsubscribe"
import { prisma } from "@/lib/prisma"

import { buildCustomerSection, buildDriverSection } from "./data-export"
import { deleteDriverPersonalData, runPrivacyRetention } from "./purge"

const tag = `priv${Date.now()}`
const DAY = 86_400_000
const STAFF = "staff.person@admobihq.com"
let n = 0

describe.skipIf(!testDatabaseUrl())("privacy of the new tables", { timeout: 60_000 }, () => {
  let orgId = 0
  let campaignId = 0
  /** A teammate whose rows must never change. */
  let mate = ""

  /** One of everything for a person. Staff-only words say PRIVATE. */
  async function fill(userId: string, audience: "customer" | "driver") {
    const subject = { subject_type: audience, subject_id: userId }
    const staff = { created_by_clerk_id: "ops_1", created_by_email: STAFF }
    await prisma.notificationPreference.create({ data: { audience, clerk_user_id: userId, type: "product_news", channel: "email", enabled: false } })
    await prisma.notificationSend.create({
      data: {
        dedupe_key: `campaign_live:campaign:${campaignId}:2026-01-01:2026-01-08:${userId}:email`, kind: "campaign_live", channel: "email", audience,
        clerk_user_id: userId, org_id: orgId, campaign_id: campaignId, status: "sent", sent_at: new Date(), error: `bounced ${userId}@example.com`,
      },
    })
    const ban = await prisma.accountRestriction.create({ data: { ...subject, ...staff, kind: "ban", reason: "PRIVATE ban", public_message: "You broke the rules.", email_hash: `e${userId}`, phone_hash: `p${userId}` } })
    await prisma.accountRestriction.create({ data: { ...subject, ...staff, kind: "ban", reason: "PRIVATE old ban", public_message: "An older message.", email_hash: `e${userId}`, lifted_at: new Date(), lifted_by_email: STAFF } })
    await prisma.accountRestriction.create({ data: { ...subject, ...staff, kind: "suspend", reason: "PRIVATE suspension", public_message: "Paused for a week.", ends_at: new Date(Date.now() + DAY) } })
    await prisma.accountRestriction.create({ data: { ...subject, ...staff, kind: "payout_hold", reason: "PRIVATE hold" } })
    await prisma.accountNote.createMany({
      data: [
        { ...subject, kind: "note", body: "PRIVATE note", author_clerk_id: "ops_1", author_email: STAFF },
        { ...subject, kind: "warning", body: "Please keep the screen clean.", author_clerk_id: "ops_1", author_email: STAFF },
      ],
    })
    const who = audience === "driver" ? "driver" : "advertiser"
    await prisma.auditEvent.createMany({
      data: [
        { entity_type: "account_restriction", entity_id: String(ban.id), summary: `Banned: ${who} Amina Otieno`, metadata: { ...subject, kind: "ban" } },
        { entity_type: "account_note", entity_id: "1", summary: `Sent a warning to ${who} Amina Otieno`, metadata: { ...subject, kind: "warning" } },
        { entity_type: "platform_user", entity_id: userId, summary: `Signed out everywhere: ${who} Amina Otieno` },
      ].map((e) => ({ ...e, app: tag, actor_type: "ops_user", actor_user_id: "ops_1", actor_email: STAFF, action: "create" })),
    })
    if (audience === "driver") return
    await prisma.savedView.create({ data: { audience, clerk_user_id: userId, page: "reports", name: "My taxis", query: { market: "Karen" } } })
    await prisma.orgReportRecipient.create({ data: { org_id: orgId, clerk_user_id: userId, kind: "monthly" } })
    await prisma.reportShareLink.create({ data: { campaign_id: campaignId, org_id: orgId, token_hash: `SECRET-share-${userId}`, created_by: userId, expires_at: new Date(Date.now() + DAY) } })
    await prisma.campaignCreativeChange.create({
      data: { campaign_id: campaignId, old_name: "old.png", new_name: "fresh.png", status: "rejected", requested_by: userId, reviewed_by_email: STAFF, review_reason: "Too dark" },
    })
    await prisma.campaignFeedback.create({
      data: { campaign_id: campaignId, token_hash: `SECRET-fb-${userId}`, recipient_key: userId, score: 4, comment: "Lovely screens", submitted_at: new Date(), expires_at: new Date(Date.now() + DAY) },
    })
  }
  const rowsOf = async (userId: string) => {
    const clerk_user_id = userId
    return {
      preferences: await prisma.notificationPreference.count({ where: { clerk_user_id } }),
      sends: await prisma.notificationSend.count({ where: { OR: [{ clerk_user_id }, { dedupe_key: { contains: userId } }, { error: { contains: userId } }] } }),
      views: await prisma.savedView.count({ where: { clerk_user_id } }),
      recipients: await prisma.orgReportRecipient.count({ where: { clerk_user_id } }),
      feedback: await prisma.campaignFeedback.count({ where: { recipient_key: userId } }),
      notes: await prisma.accountNote.count({ where: { subject_id: userId } }),
    }
  }
  const restrictionsOf = (subject_id: string) =>
    prisma.accountRestriction.findMany({ where: { subject_id }, orderBy: { id: "asc" }, select: { kind: true, reason: true, public_message: true, email_hash: true, phone_hash: true, lifted_at: true } })
  const summariesOf = async (subject_id: string) =>
    (await prisma.auditEvent.findMany({ where: { app: tag, OR: [{ entity_id: subject_id }, { metadata: { path: ["subject_id"], equals: subject_id } }] }, orderBy: { id: "asc" } })).map((e) => e.summary)

  beforeEach(async () => {
    vi.stubEnv("UNSUBSCRIBE_SECRET", "test-secret")
    clerk.getUser.mockReset().mockResolvedValue({ id: "x", firstName: "Amina", createdAt: 0, emailAddresses: [], phoneNumbers: [], externalAccounts: [] })
    clerk.deleteUser.mockReset().mockResolvedValue({})
    clerk.getUserList.mockReset().mockResolvedValue({ data: [] })
    n += 1
    me.userId = `${tag}_${n}`
    mate = `${tag}_mate_${n}`
    orgId = (
      await prisma.advertiserOrg.create({ data: { name: tag, members: { create: [{ clerk_user_id: me.userId }, { clerk_user_id: mate, is_owner: true }] } } })
    ).id
    campaignId = (await prisma.campaign.create({ data: { org_id: orgId, clerk_user_id: mate, name: `${tag} Launch`, format: "taxi_top" } })).id
  })

  afterAll(async () => {
    vi.unstubAllEnvs()
    const mine = { startsWith: tag }
    const orgs = (await prisma.advertiserOrg.findMany({ where: { name: mine }, select: { id: true } })).map((o) => o.id)
    await prisma.notificationSend.deleteMany({ where: { org_id: { in: orgs } } })
    await prisma.notificationPreference.deleteMany({ where: { clerk_user_id: mine } })
    await prisma.savedView.deleteMany({ where: { clerk_user_id: mine } })
    await prisma.accountRestriction.deleteMany({ where: { subject_id: mine } })
    await prisma.accountNote.deleteMany({ where: { subject_id: mine } })
    await prisma.auditEvent.deleteMany({ where: { OR: [{ app: tag }, { actor_user_id: mine }, { org_id: { in: orgs } }] } })
    await prisma.safetyIncident.deleteMany({ where: { OR: [{ driver_clerk_user_id: mine }, { client_request_id: mine }] } })
    await prisma.payment.deleteMany({ where: { org_id: { in: orgs } } })
    await prisma.billingDocument.deleteMany({ where: { org_id: { in: orgs } } })
    await prisma.campaign.deleteMany({ where: { org_id: { in: orgs } } })
    await prisma.advertiserOrg.deleteMany({ where: { id: { in: orgs } } })
  })

  const NOTHING = { preferences: 0, sends: 0, views: 0, recipients: 0, feedback: 0, notes: 0 }

  describe("deleting an account", () => {
    it("removes an advertiser's rows, keeps the facts without the person, and leaves a teammate alone", async () => {
      await fill(me.userId, "customer")
      await fill(mate, "customer")
      const unanswered = await prisma.campaign.create({ data: { org_id: orgId, clerk_user_id: mate, name: `${tag} Two`, format: "taxi_top" } })
      await prisma.campaignFeedback.create({ data: { campaign_id: unanswered.id, token_hash: `SECRET-un-${me.userId}`, recipient_key: me.userId, expires_at: new Date(Date.now() + DAY) } })
      const before = { rows: await rowsOf(mate), restrictions: await restrictionsOf(mate), audit: await summariesOf(mate) }

      expect((await DELETE(new Request("http://localhost", { method: "DELETE" }))).status).toBe(200)

      expect(await rowsOf(me.userId)).toEqual(NOTHING)
      // The campaign keeps its score, and that the message went, with nobody's name on them.
      expect(await prisma.campaignFeedback.findMany({ where: { campaign_id: { in: [campaignId, unanswered.id] }, recipient_key: { not: mate } } })).toMatchObject([{ score: 4, comment: "Lovely screens" }])
      const [send] = await prisma.notificationSend.findMany({ where: { org_id: orgId, clerk_user_id: null } })
      expect(send).toMatchObject({ kind: "campaign_live", status: "sent", campaign_id: campaignId, error: null })
      expect(send!.dedupe_key).toMatch(new RegExp(`^campaign_live:campaign:${campaignId}:2026-01-01:2026-01-08:deleted-\\d+:email$`))
      // The team's link keeps working, and the history of the campaign stays whole.
      expect(await prisma.reportShareLink.count({ where: { created_by: me.userId, revoked_at: null } })).toBe(1)
      expect(await prisma.campaignCreativeChange.count({ where: { requested_by: me.userId } })).toBe(1)

      expect({ rows: await rowsOf(mate), restrictions: await restrictionsOf(mate), audit: await summariesOf(mate) }).toEqual(before)
    })

    it("keeps the evidence of a ban that still stands, and nothing else staff wrote", async () => {
      await fill(me.userId, "customer")
      expect((await DELETE(new Request("http://localhost", { method: "DELETE" }))).status).toBe(200)
      expect(await restrictionsOf(me.userId)).toEqual([
        { kind: "ban", reason: "PRIVATE ban", public_message: "You broke the rules.", email_hash: `e${me.userId}`, phone_hash: `p${me.userId}`, lifted_at: null },
        { kind: "suspend", reason: "They deleted their account.", public_message: null, email_hash: null, phone_hash: null, lifted_at: null },
        { kind: "payout_hold", reason: "They deleted their account.", public_message: null, email_hash: null, phone_hash: null, lifted_at: null },
      ])
      expect(await summariesOf(me.userId)).toEqual(["Banned: advertiser (deleted account)", "Sent a warning to advertiser (deleted account)", "Signed out everywhere: advertiser (deleted account)"])
    })

    it("deletes a suspension that ended by its date", async () => {
      await prisma.accountRestriction.create({
        data: { subject_type: "customer", subject_id: me.userId, kind: "suspend", reason: "PRIVATE ended", public_message: "Paused.", ends_at: new Date(Date.now() - DAY), created_by_clerk_id: "ops_1", created_by_email: STAFF },
      })
      expect((await DELETE(new Request("http://localhost", { method: "DELETE" }))).status).toBe(200)
      expect(await restrictionsOf(me.userId)).toEqual([])
    })

    it("takes their email off the activity they caused, the deletion itself included", async () => {
      const line = (actor_user_id: string, actor_type = "customer") =>
        prisma.auditEvent.create({ data: { app: tag, actor_type, actor_user_id, actor_email: "amina@example.com", action: "create", entity_type: "campaign", entity_id: "1", summary: "Created a campaign" } })
      await line(me.userId)
      const other = await line(mate)
      const customer = await import("@/lib/customer/customer-clerk")
      vi.spyOn(customer, "getCustomerEmail").mockResolvedValue("amina@example.com")
      expect((await DELETE(new Request("http://localhost", { method: "DELETE" }))).status).toBe(200)
      vi.restoreAllMocks()
      const mine = await prisma.auditEvent.findMany({ where: { actor_user_id: me.userId }, orderBy: { id: "asc" }, select: { summary: true, actor_email: true } })
      expect(mine).toEqual([{ summary: "Created a campaign", actor_email: null }, { summary: "Deleted their account", actor_email: null }])
      expect((await prisma.auditEvent.findUniqueOrThrow({ where: { id: other.id } })).actor_email).toBe("amina@example.com")
    })

    it("keeps the end date of a suspension when the name goes", async () => {
      await prisma.auditEvent.create({
        data: { app: tag, actor_type: "ops_user", action: "create", entity_type: "account_restriction", entity_id: "1", summary: "Suspended: driver Amina Otieno until 2030-01-31", metadata: { subject_type: "driver", subject_id: me.userId, kind: "suspend" } },
      })
      await deleteDriverPersonalData(me.userId)
      // A second try, after the sign-in account couldn't be deleted, changes nothing.
      await deleteDriverPersonalData(me.userId)
      expect(await summariesOf(me.userId)).toEqual(["Suspended: driver (deleted account) until 2030-01-31"])
    })

    it("still blocks them when the sign-in account couldn't be deleted", async () => {
      await fill(me.userId, "customer")
      clerk.deleteUser.mockRejectedValue(new Error("Clerk is down"))
      expect((await DELETE(new Request("http://localhost", { method: "DELETE" }))).status).toBe(502)
      expect((await restrictionsOf(me.userId)).filter((r) => !r.lifted_at).map((r) => r.kind)).toEqual(["ban", "suspend", "payout_hold"])
    })

    it("does the same for a driver", async () => {
      await fill(me.userId, "driver")
      expect(await deleteDriverPersonalData(me.userId)).toEqual({ ok: true })
      expect(await rowsOf(me.userId)).toEqual(NOTHING)
      expect((await restrictionsOf(me.userId)).map((r) => [r.kind, r.email_hash])).toEqual([["ban", `e${me.userId}`], ["suspend", null], ["payout_hold", null]])
      expect((await summariesOf(me.userId))[0]).toBe("Banned: driver (deleted account)")
    })
  })

  describe("an unsubscribe link", () => {
    const params = () => ({ params: Promise.resolve({ token: unsubscribeToken({ audience: "customer", clerkUserId: me.userId, type: "win_back" })! }) })
    const press = async () => (await pressUnsubscribe(new Request("http://localhost", { method: "POST" }), params())).json()
    const saved = () => prisma.notificationPreference.count({ where: { clerk_user_id: me.userId } })

    it("does nothing once the account is deleted, and says the emails are off", async () => {
      clerk.getUser.mockRejectedValue(Object.assign(new Error("Not Found"), { status: 404 }))
      expect(await press()).toMatchObject({ subscribed: false })
      expect(await saved()).toBe(0)
      expect(await (await openUnsubscribe(new Request("http://localhost"), params())).json()).toMatchObject({ subscribed: false })
    })

    it("still turns the email off when the sign-in service can't be asked", async () => {
      clerk.getUser.mockRejectedValue(new Error("timeout"))
      expect(await press()).toMatchObject({ subscribed: false })
      expect(await saved()).toBe(1)
    })
  })

  describe("the data export", () => {
    const ctx = () => ({ userId: me.userId, orgId, isOwner: false, canManageOrg: false, canReadBilling: true, clerk: { users: clerk, sessions: { getSessionList: async () => ({ data: [] }) } } as unknown as ClerkClient })
    const SECTIONS = ["account", "organization", "team", "campaigns", "billing", "support", "notifications"] as const

    it("holds what an advertiser gave us and what we sent them, never what staff wrote privately", async () => {
      await fill(me.userId, "customer")
      await prisma.accountRestriction.create({ data: { subject_type: "org", subject_id: String(orgId), kind: "suspend", reason: "PRIVATE org reason", public_message: "Please pay your invoice.", created_by_clerk_id: "ops_1", created_by_email: STAFF } })
      // A teammate's rows are theirs, not the caller's.
      await prisma.savedView.create({ data: { audience: "customer", clerk_user_id: mate, page: "reports", name: "MATE view", query: {} } })
      await prisma.accountNote.create({ data: { subject_type: "customer", subject_id: mate, kind: "warning", body: "MATE warning", author_clerk_id: "ops_1", author_email: STAFF } })
      await prisma.campaignFeedback.create({ data: { campaign_id: campaignId, token_hash: `SECRET-mate-${mate}`, recipient_key: mate, score: 1, comment: "MATE comment", submitted_at: new Date(), expires_at: new Date() } })

      const built = await Promise.all(SECTIONS.map((s) => buildCustomerSection(s, ctx())))
      const text = JSON.stringify(built)
      for (const shown of [
        "You broke the rules.", "An older message.", "Paused for a week.", "Please keep the screen clean.", "Please pay your invoice.",
        "My taxis", "market: Karen", "Lovely screens", "fresh.png", "Too dark", "Product news and announcements", "Campaign live", "Monthly report",
      ]) expect(text).toContain(shown)
      for (const hidden of ["PRIVATE", "MATE", STAFF, "SECRET", `e${me.userId}`, "ops_1", "Payouts on hold"]) expect(text).not.toContain(hidden)
      await prisma.accountRestriction.deleteMany({ where: { subject_type: "org", subject_id: String(orgId) } })
    })

    it("shows warnings to the organization only to someone who manages it, without who wrote them", async () => {
      const org = { subject_type: "org", subject_id: String(orgId), author_clerk_id: "ops_1", author_email: STAFF }
      await prisma.accountNote.createMany({
        data: [
          { ...org, kind: "warning", body: "Please pay on time." },
          { ...org, kind: "note", body: "PRIVATE org note" },
          { ...org, subject_id: `${tag}-other`, kind: "warning", body: "OTHER org warning" },
        ],
      })
      const text = async (canManageOrg: boolean) => JSON.stringify(await buildCustomerSection("organization", { ...ctx(), canManageOrg }))
      const manager = await text(true)
      expect(manager).toContain("Please pay on time.")
      for (const hidden of ["PRIVATE", "OTHER", STAFF, "ops_1"]) expect(manager).not.toContain(hidden)
      expect(await text(false)).not.toContain("Warnings")
      await prisma.accountNote.deleteMany({ where: { subject_type: "org", author_clerk_id: "ops_1", subject_id: String(orgId) } })
    })

    it("names the invoice a payment was for", async () => {
      const doc = await prisma.billingDocument.create({
        data: { kind: "invoice", number: `INV-${tag}`, status: "sent", org_id: orgId, customer: {}, lines: [], issue_date: new Date(), due_date: new Date(), subtotal_kes: 100, discount_kes: 0, tax_kes: 0, total_kes: 100, created_by: "ops_1" },
      })
      await prisma.payment.create({ data: { org_id: orgId, reference: `${tag}-pay`, amount_kes: 100, status: "success", billing_document_id: doc.id } })
      await prisma.payment.create({ data: { org_id: orgId, reference: `${tag}-topup`, amount_kes: 50, status: "success" } })
      const { blocks } = await buildCustomerSection("billing", ctx())
      const table = blocks.find((b) => b.kind === "table" && b.caption === "Payments")
      if (table?.kind !== "table") throw new Error("no payments table")
      const invoice = table.headers.indexOf("Invoice")
      expect(Object.fromEntries(table.rows.map((r) => [r[0], r[invoice]]))).toEqual({ [`${tag}-pay`]: `INV-${tag}`, [`${tag}-topup`]: "" })
    })

    it("does the same for a driver, with the place given on an SOS", async () => {
      await fill(me.userId, "driver")
      await prisma.safetyIncident.create({ data: { driver_clerk_user_id: me.userId, type: "breakdown", reported_place: "Near Yaya Centre", logged_by_clerk_id: "ops_1", logged_by_name: "PRIVATE staff name" } })
      const text = JSON.stringify(await Promise.all((["account", "safety", "notifications"] as const).map((s) => buildDriverSection(s, ctx()))))
      for (const shown of ["You broke the rules.", "Please keep the screen clean.", "Near Yaya Centre", "Product news and announcements"]) expect(text).toContain(shown)
      for (const hidden of ["PRIVATE", STAFF, "ops_1", "Payouts on hold"]) expect(text).not.toContain(hidden)
    })
  })

  describe("retention", () => {
    const old = new Date("2001-01-01T00:00:00Z")
    // Long before any other row, so nothing else in this database is old enough to be touched.
    const now = new Date("2005-01-01T00:00:00Z")
    const incident = async (data: object) => {
      const row = await prisma.safetyIncident.create({ data: { type: "other", status: "resolved", client_request_id: `${tag}-${++n}`, ...data } })
      await prisma.$executeRaw`UPDATE safety_incidents SET updated_at = ${old} WHERE id = ${row.id}`
      return row.id
    }
    const read = (id: number) => prisma.safetyIncident.findUniqueOrThrow({ where: { id }, select: { reported_place: true, driver_name: true, logged_by_name: true } })

    it("clears the place from an old SOS, and the name of a caller without an account", async () => {
      const placeOnly = await incident({ driver_clerk_user_id: me.userId, driver_name: "Amina Otieno", reported_place: "Near Yaya Centre" })
      const caller = await incident({ driver_name: "Brian Caller", logged_by_name: "Staff" })
      expect((await runPrivacyRetention({ enforce: false, now })).closedIncidents.incidents).toBe(2)
      await runPrivacyRetention({ enforce: true, now })
      // Someone with an account is renamed when they delete it.
      expect(await read(placeOnly)).toEqual({ reported_place: null, driver_name: "Amina Otieno", logged_by_name: null })
      expect(await read(caller)).toEqual({ reported_place: null, driver_name: null, logged_by_name: "Staff" })
      // Found once, not every week.
      expect((await runPrivacyRetention({ enforce: false, now })).closedIncidents.incidents).toBe(0)
    })

    it("takes the scrambled address off an old message to someone without an account, and keeps the message", async () => {
      const hash = "a".repeat(64)
      const send = (subject: string, claimed_at: Date, clerk_user_id: string | null = null) =>
        prisma.notificationSend.create({
          data: { dedupe_key: `campaign_live:campaign:${campaignId}:${subject}:${clerk_user_id ?? `email-${hash}`}:email`, kind: "campaign_live", channel: "email", audience: "customer", clerk_user_id, org_id: orgId, campaign_id: campaignId, status: "sent", sent_at: claimed_at, claimed_at, error: clerk_user_id ? null : "bounced caller@example.com" },
        })
      const past = await send("2001-01-01", old)
      const recent = await send("2004-12-31", new Date("2004-12-31T00:00:00Z"))
      const member = await send("2001-01-01", old, me.userId)
      const key = async (id: number) => (await prisma.notificationSend.findUniqueOrThrow({ where: { id } })).dedupe_key

      expect((await runPrivacyRetention({ enforce: false, now })).accountlessMessages.messages).toBe(1)
      expect(await key(past.id)).toBe(past.dedupe_key)
      await runPrivacyRetention({ enforce: true, now })
      // The start stays: the daily job reads it to see that the campaign's message went.
      expect(await prisma.notificationSend.findUniqueOrThrow({ where: { id: past.id } })).toMatchObject({ dedupe_key: `campaign_live:campaign:${campaignId}:2001-01-01:deleted-${past.id}:email`, status: "sent", error: null })
      expect([await key(recent.id), await key(member.id)]).toEqual([recent.dedupe_key, member.dedupe_key])
      expect((await runPrivacyRetention({ enforce: false, now })).accountlessMessages.messages).toBe(0)
    })

    it("keeps the scrambled address while the campaign is still to run or running, so approving it again can't write twice", async () => {
      const dates = (ends_on: string) => prisma.campaign.update({ where: { id: campaignId }, data: { starts_on: old, ends_on: new Date(ends_on) } })
      const sent = await prisma.notificationSend.create({
        data: { dedupe_key: `campaign_live:campaign:${campaignId}:2001-01-01:email-${"b".repeat(64)}:email`, kind: "campaign_live", channel: "email", audience: "customer", org_id: orgId, campaign_id: campaignId, status: "sent", sent_at: old, claimed_at: old },
      })
      const key = async () => (await prisma.notificationSend.findUniqueOrThrow({ where: { id: sent.id } })).dedupe_key
      // Its last day is today.
      await dates("2005-01-01")
      expect((await runPrivacyRetention({ enforce: true, now })).accountlessMessages.messages).toBe(0)
      expect(await key()).toBe(sent.dedupe_key)
      await dates("2004-12-31")
      expect((await runPrivacyRetention({ enforce: true, now })).accountlessMessages.messages).toBe(1)
      expect(await key()).toBe(`campaign_live:campaign:${campaignId}:2001-01-01:deleted-${sent.id}:email`)
    })

    it("deletes a deleted person's blocks once they are over, and nobody else's", async () => {
      const block = async (subject_id: string, kind: string, over: object, summary: string) => {
        const row = await prisma.accountRestriction.create({ data: { subject_type: "driver", subject_id, kind, reason: "r", created_by_clerk_id: "ops_1", created_by_email: STAFF, ...over } })
        await prisma.auditEvent.create({ data: { app: tag, actor_type: "ops_user", action: "create", entity_type: "account_restriction", entity_id: String(row.id), summary, metadata: { subject_type: "driver", subject_id, kind } } })
        return row.id
      }
      const gone = "driver (deleted account)"
      const another = `${me.userId}_2`
      const named = `${me.userId}_3`
      await block(me.userId, "ban", { lifted_at: old }, `Banned: ${gone}`)
      await block(me.userId, "suspend", { ends_at: old }, `Suspended: ${gone} until 2001-01-01`)
      const standing = [
        await block(me.userId, "ban", {}, `Banned: ${gone}`),
        await block(another, "suspend", { ends_at: new Date("2006-01-01") }, `Suspended: ${gone} until 2006-01-01`),
        await block(mate, "suspend", { ends_at: old }, "Suspended: driver Amina until 2001-01-01"),
        // People choose their own names.
        await block(mate, "ban", { lifted_at: old }, "Banned: driver Jane (deleted account)"),
        await block(mate, "ban", { lifted_at: old }, "Banned: driver Jane driver (deleted account)"),
        await block(named, "suspend", { ends_at: old }, "Suspended: driver Jane (deleted account) until 2001-01-01"),
      ]
      const left = async () => (await prisma.accountRestriction.findMany({ where: { subject_id: { in: [me.userId, another, mate, named] } }, orderBy: { id: "asc" } })).map((r) => r.id)

      expect((await runPrivacyRetention({ enforce: false, now })).endedBlocks.blocks).toBe(2)
      expect(await left()).toHaveLength(8)
      await runPrivacyRetention({ enforce: true, now })
      expect(await left()).toEqual(standing)
    })

    it("drops the hashes of a lifted ban, and keeps those of one that stands", async () => {
      await fill(me.userId, "driver")
      const before = await restrictionsOf(me.userId)
      await runPrivacyRetention({ enforce: false, now })
      expect(await restrictionsOf(me.userId)).toEqual(before)
      await runPrivacyRetention({ enforce: true, now })
      expect((await restrictionsOf(me.userId)).filter((r) => r.kind === "ban").map((r) => [Boolean(r.lifted_at), r.email_hash])).toEqual([[false, `e${me.userId}`], [true, null]])
    })
  })
})
