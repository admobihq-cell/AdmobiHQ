import type { Prisma } from "@prisma/client"
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest"

import { testDatabaseUrl } from "@/lib/test-database-url"

const expo = vi.hoisted(() => vi.fn())
const email = vi.hoisted(() => vi.fn())
const adminEmail = vi.hoisted(() => vi.fn())
const contacts = vi.hoisted(() => vi.fn())
const staffAlert = vi.hoisted(() => vi.fn())
vi.mock("@/lib/push/expo-push", async () => ({
  ...(await vi.importActual<typeof import("@/lib/push/expo-push")>("@/lib/push/expo-push")),
  sendExpoPushMessages: expo,
}))
vi.mock("@/lib/email/send-email", () => ({ sendEmail: email, sendAdminEmail: adminEmail }))
vi.mock("@/lib/notifications/contacts", () => ({ resolveContacts: contacts }))
vi.mock("@/lib/push/ops-alerts", () => ({ notifyOpsStaffAlert: staffAlert }))
vi.mock("@/lib/ops-staff", () => ({
  loadOpsStaff: vi.fn(async () => [
    { userId: "staff_yes", email: null, role: "member", permissions: ["announcements"] },
    { userId: "staff_no", email: null, role: "member", permissions: ["leads"] },
  ]),
}))
vi.mock("@/lib/realtime", async () => ({ ...(await vi.importActual<object>("@/lib/realtime")), publishLive: vi.fn() }))

import { forgetRestrictions } from "@/lib/access/restrictions"
import { prisma } from "@/lib/prisma"

import { planHolidays } from "./holidays"
import { claimHoliday, runHolidayGreetings, sendConfirmedHoliday } from "./send-greetings"

const tag = `hol${Date.now()}`
const date = (day: string) => new Date(`${day}T00:00:00Z`)
/** 08:00 in Nairobi, far from any real row. No moon holiday is expected near 10 July 2090. */
const at = (day: string, time = "05:00") => () => new Date(`${day}T${time}:00Z`)

describe.skipIf(!testDatabaseUrl())("holiday greetings", { timeout: 60_000 }, () => {
  let n = 0
  let owner = ""
  let driver = ""
  let org = 0
  /** Addresses that differ from `<id>@example.com`. */
  const address = new Map<string, string>()

  const flag = (enabled: boolean) =>
    prisma.platformFlag.upsert({
      where: { key: "holiday_greetings" },
      create: { key: "holiday_greetings", enabled, first_enabled_at: new Date(), updated_by_email: tag },
      update: { enabled, first_enabled_at: new Date() },
    })
  const clearHolidays = async () => {
    await prisma.holidayGreeting.deleteMany({ where: { year: { gte: 2090 } } })
    await prisma.announcementBroadcast.deleteMany({ where: { audience: "holiday" } })
    await prisma.notificationSend.deleteMany({ where: { kind: "holiday_greeting" } })
  }
  const holiday = (key: string, day: string, over: Partial<Prisma.HolidayGreetingUncheckedCreateInput> = {}) =>
    prisma.holidayGreeting.create({
      data: {
        holiday_key: key, year: Number(day.slice(0, 4)), name: key, date: date(day), channels: ["in_app", "push", "email"], audiences: ["customer", "driver"],
        title: `Happy ${key}`, body: "We wish you a good day.", email_subject: `Happy ${key}`, email_body: "Hi {{first_name}},\n\nWe wish you a good day.", ...over,
      },
    })
  const row = (id: number) => prisma.holidayGreeting.findUniqueOrThrow({ where: { id }, include: { broadcast: true } })
  /** What someone's ledger says went, e.g. ["in_app", "push", "email"]. */
  const got = async (id: string) =>
    (await prisma.notificationSend.findMany({ where: { kind: "holiday_greeting", clerk_user_id: id, status: "sent" }, orderBy: { id: "asc" } })).map((r) => r.channel)
  const emailsTo = (who: string) => email.mock.calls.filter((call) => call[0] === who)
  const choose = (audience: string, id: string, channel: string) =>
    prisma.notificationPreference.create({ data: { audience, clerk_user_id: id, type: "holiday_greetings", channel, enabled: false } })
  const restrict = async (subject_type: string, subject_id: string, kind: string) => {
    await prisma.accountRestriction.create({ data: { subject_type, subject_id, kind, reason: tag, created_by_email: tag, created_by_clerk_id: tag } as Prisma.AccountRestrictionUncheckedCreateInput })
    forgetRestrictions()
  }

  beforeEach(async () => {
    vi.clearAllMocks()
    vi.stubEnv("UNSUBSCRIBE_SECRET", "test-secret")
    address.clear()
    n += 1
    owner = `${tag}_c${n}`
    driver = `${tag}_d${n}`
    await clearHolidays()
    org = (await prisma.advertiserOrg.create({ data: { name: `${tag} ${n}` } })).id
    await prisma.advertiserMember.create({ data: { org_id: org, clerk_user_id: owner, is_owner: true } })
    await prisma.driverProfile.create({ data: { clerk_user_id: driver, status: "approved" } })
    await prisma.customerPushToken.create({ data: { expo_push_token: `tok_${owner}`, clerk_user_id: owner } })
    await prisma.driverPushToken.create({ data: { expo_push_token: `tok_${driver}`, clerk_user_id: driver } })
    await flag(true)
    expo.mockImplementation(async (messages: { to: string }[]) => ({ outcomes: messages.map((m) => ({ status: "queued", token: m.to, ticketId: `t_${m.to}_${Math.random()}` })), invalidTokens: [] }))
    email.mockResolvedValue({ success: true })
    adminEmail.mockResolvedValue({ success: true })
    staffAlert.mockResolvedValue(1)
    contacts.mockImplementation(async (_audience: string, ids: string[]) => ({
      contacts: new Map(ids.map((id) => [id, { firstName: "Amina", email: address.get(id) ?? `${id}@example.com` }])),
      failed: new Set(),
    }))
  })

  afterAll(async () => {
    vi.unstubAllEnvs()
    const mine = { clerk_user_id: { startsWith: tag } }
    await clearHolidays()
    await prisma.accountRestriction.deleteMany({ where: { reason: tag } })
    await prisma.notificationPreference.deleteMany({ where: mine })
    await prisma.customerNotification.deleteMany({ where: mine })
    await prisma.driverNotification.deleteMany({ where: mine })
    await prisma.customerPushToken.deleteMany({ where: mine })
    await prisma.driverPushToken.deleteMany({ where: mine })
    await prisma.pushTicket.deleteMany({ where: { expo_push_token: { contains: tag } } })
    await prisma.driverProfile.deleteMany({ where: mine })
    await prisma.advertiserMember.deleteMany({ where: mine })
    await prisma.advertiserOrg.deleteMany({ where: { name: { startsWith: tag } } })
    await prisma.platformFlag.update({ where: { key: "holiday_greetings" }, data: { enabled: false, first_enabled_at: null } })
    await prisma.$disconnect()
  })

  it("sends nothing while it is off", async () => {
    await flag(false)
    const h = await holiday("christmas", "2090-12-25")
    expect(await runHolidayGreetings(at("2090-12-25"))).toEqual({ off: true })
    expect((await row(h.id)).status).toBe("planned")
    expect(email).not.toHaveBeenCalled()
  })

  it("greets every advertiser and driver once, each in their own email, and a second run sends nothing", async () => {
    const h = await holiday("christmas", "2090-12-25")
    const first = await runHolidayGreetings(at("2090-12-25"))
    expect(first).toMatchObject({ failedSteps: [] })
    expect(await got(owner)).toEqual(["in_app", "push", "email"])
    expect(await got(driver)).toEqual(["in_app", "push", "email"])
    expect(emailsTo(`${owner}@example.com`)).toHaveLength(1)
    for (const [to, , html, options] of email.mock.calls) {
      expect(typeof to).toBe("string")
      expect(html).toContain("Hi Amina,")
      expect(options.headers["List-Unsubscribe"]).toBeTruthy()
    }
    const done = await row(h.id)
    expect(done).toMatchObject({ status: "sent", broadcast: { audience: "holiday", status: "sent", email_failed_count: 0 } })
    expect(done.broadcast!.target_count).toBe(done.broadcast!.delivered_count)
    expect(done.broadcast!.email_sent_count).toBe(email.mock.calls.length)

    email.mockClear()
    expo.mockClear()
    await runHolidayGreetings(at("2090-12-25", "09:00"))
    expect(email).not.toHaveBeenCalled()
    expect(expo).not.toHaveBeenCalled()
    expect(await prisma.announcementBroadcast.count({ where: { audience: "holiday" } })).toBe(1)
  })

  it("sends once when two runs overlap", async () => {
    await holiday("christmas", "2090-12-25")
    await Promise.all([runHolidayGreetings(at("2090-12-25")), runHolidayGreetings(at("2090-12-25"))])
    expect(emailsTo(`${owner}@example.com`)).toHaveLength(1)
    expect(await prisma.customerNotification.count({ where: { clerk_user_id: owner } })).toBe(1)
    expect(await prisma.announcementBroadcast.count({ where: { audience: "holiday" } })).toBe(1)
  })

  it("never sends on a date nobody confirmed, and reminds ops a week and a day before", async () => {
    const h = await holiday("eid_al_fitr", "2090-07-10")
    await runHolidayGreetings(at("2090-07-02"))
    expect(adminEmail).not.toHaveBeenCalled()
    await runHolidayGreetings(at("2090-07-03"))
    await runHolidayGreetings(at("2090-07-04"))
    expect(adminEmail).toHaveBeenCalledTimes(1)
    expect(staffAlert).toHaveBeenCalledWith(expect.objectContaining({ onlyUserIds: ["staff_yes"] }))
    await runHolidayGreetings(at("2090-07-09"))
    expect(adminEmail).toHaveBeenCalledTimes(2)
    await runHolidayGreetings(at("2090-07-10"))
    await runHolidayGreetings(at("2090-07-11"))
    expect(adminEmail).toHaveBeenCalledTimes(2)
    expect((await row(h.id)).status).toBe("planned")
    expect(await got(owner)).toEqual([])
    expect(await claimHoliday(h.id, "2090-07-10")).toBe(false)
    expect((await row(h.id)).status).toBe("planned")
  })

  it("tries the reminder again the next day when it couldn't be sent", async () => {
    await holiday("eid_al_fitr", "2090-07-10")
    adminEmail.mockRejectedValueOnce(new Error("Resend is down"))
    expect(await runHolidayGreetings(at("2090-07-03"))).toMatchObject({ reminded: 0, failedSteps: [expect.stringContaining("reminder")] })
    expect(await runHolidayGreetings(at("2090-07-04"))).toMatchObject({ reminded: 1, failedSteps: [] })
  })

  it("sends a confirmed moon holiday on its day", async () => {
    await holiday("eid_al_fitr", "2090-07-10", { date_confirmed_at: new Date() })
    await runHolidayGreetings(at("2090-07-09"))
    expect(await got(owner)).toEqual([])
    await runHolidayGreetings(at("2090-07-10"))
    expect(await got(owner)).toEqual(["in_app", "push", "email"])
  })

  it("never sends a missed day late, by Nairobi's days", async () => {
    const h = await holiday("christmas", "2090-12-25", { channels: ["in_app"] })
    // 00:30 on the 26th in Nairobi is still the 25th in UTC.
    await runHolidayGreetings(at("2090-12-25", "21:30"))
    await runHolidayGreetings(at("2090-12-26"))
    expect(await got(owner)).toEqual([])
    expect((await row(h.id)).status).toBe("planned")
  })

  it("stops at midnight, and the next day only closes it", async () => {
    const h = await holiday("christmas", "2090-12-25")
    let calls = 0
    // Midnight passes after the inbox and phones, before the emails.
    const clock = () => (++calls <= 2 ? at("2090-12-25", "20:59")() : at("2090-12-25", "21:01")())
    expect(await runHolidayGreetings(clock)).toMatchObject({ failedSteps: [expect.stringContaining("midnight")] })
    expect(await got(owner)).toEqual(["in_app", "push"])
    expect((await row(h.id)).status).toBe("sending")
    await runHolidayGreetings(at("2090-12-26"))
    expect(email).not.toHaveBeenCalled()
    expect(await row(h.id)).toMatchObject({ status: "sent", broadcast: { status: "sent" } })
  })

  it("leaves out holidays that are off or skipped", async () => {
    await holiday("christmas", "2090-12-25", { enabled: false })
    await holiday("custom_party", "2090-12-25", { status: "skipped" })
    await runHolidayGreetings(at("2090-12-25"))
    expect(await got(owner)).toEqual([])
  })

  it("gives someone who turned greetings off the inbox note only", async () => {
    await choose("customer", owner, "push")
    await choose("customer", owner, "email")
    await holiday("christmas", "2090-12-25")
    await runHolidayGreetings(at("2090-12-25"))
    expect(await got(owner)).toEqual(["in_app"])
    expect(emailsTo(`${owner}@example.com`)).toEqual([])
  })

  it("greets someone who is both an advertiser and a driver once, and respects the choices on either account", async () => {
    address.set(owner, "both@example.com")
    address.set(driver, "Both@Example.com ")
    await choose("driver", driver, "email")
    await holiday("christmas", "2090-12-25")
    await runHolidayGreetings(at("2090-12-25"))
    expect(await got(owner)).toEqual(["in_app", "push"])
    expect(await got(driver)).toEqual([])
    expect(email.mock.calls.filter((c) => String(c[0]).toLowerCase().includes("both@"))).toEqual([])
  })

  it("stays with the account that was greeted first when the person joins as an advertiser later that day", async () => {
    const h = await holiday("christmas", "2090-12-25")
    await prisma.advertiserMember.deleteMany({ where: { clerk_user_id: owner } })
    await runHolidayGreetings(at("2090-12-25"))
    await prisma.advertiserMember.create({ data: { org_id: org, clerk_user_id: owner } })
    address.set(owner, `${driver}@example.com`)
    await prisma.holidayGreeting.update({ where: { id: h.id }, data: { status: "sending" } })
    await runHolidayGreetings(at("2090-12-25", "09:00"))
    expect(await got(driver)).toEqual(["in_app", "push", "email"])
    expect(await got(owner)).toEqual([])
  })

  it("holds drivers back while advertisers' addresses can't be read, then greets them on the next run", async () => {
    const h = await holiday("christmas", "2090-12-25")
    const working = contacts.getMockImplementation()!
    contacts.mockImplementation(async (audience: string, ids: string[]) => (audience === "customer" ? { contacts: new Map(), failed: new Set(ids) } : working(audience, ids)))
    const run = await runHolidayGreetings(at("2090-12-25"))
    expect((run as { failedSteps: string[] }).failedSteps.join()).toContain("couldn't be checked")
    expect(await got(driver)).toEqual([])
    expect(await got(owner)).toEqual(["in_app", "push"])
    expect((await row(h.id)).status).toBe("sending")
    contacts.mockImplementation(working)
    await runHolidayGreetings(at("2090-12-25", "09:00"))
    expect(await got(driver)).toEqual(["in_app", "push", "email"])
    expect(await got(owner)).toEqual(["in_app", "push", "email"])
    expect((await row(h.id)).status).toBe("sent")
  })

  it("sends nothing to banned people, on either account, or to members of a suspended organization", async () => {
    await restrict("org", String(org), "suspend")
    address.set(owner, "same@example.com")
    address.set(driver, "same@example.com")
    await holiday("christmas", "2090-12-25")
    await runHolidayGreetings(at("2090-12-25"))
    expect([await got(owner), await got(driver)]).toEqual([[], []])
    await prisma.accountRestriction.deleteMany({ where: { reason: tag } })
    await restrict("driver", driver, "ban")
    await clearHolidays()
    address.clear()
    await holiday("christmas", "2091-12-25")
    await runHolidayGreetings(at("2091-12-25"))
    expect(await got(driver)).toEqual([])
    expect(await got(owner)).toEqual(["in_app", "push", "email"])
    await prisma.accountRestriction.deleteMany({ where: { reason: tag } })
    forgetRestrictions()
  })

  it("keeps a second holiday on the same or the next day to the inbox", async () => {
    await holiday("labour_day", "2090-05-01", { channels: ["in_app", "push"] })
    const eid = await holiday("eid_al_adha", "2090-05-01", { date_confirmed_at: new Date() })
    const next = await holiday("custom_next", "2090-05-02")
    const later = await holiday("custom_later", "2090-05-03")
    await runHolidayGreetings(at("2090-05-01"))
    expect((await got(owner)).sort()).toEqual(["email", "in_app", "in_app", "push"])
    expect((await row(eid.id)).broadcast!.channels).toEqual(["in_app", "push", "email"])
    await runHolidayGreetings(at("2090-05-02"))
    expect((await row(next.id)).broadcast!.channels).toEqual(["in_app"])
    await runHolidayGreetings(at("2090-05-03"))
    expect((await row(later.id)).broadcast!.channels).toEqual(["in_app", "push", "email"])
  })

  it("keeps a greeting open when an email fails, and sends only that one on the next run", async () => {
    const h = await holiday("christmas", "2090-12-25")
    email.mockImplementation(async (to: string) => {
      if (to === `${owner}@example.com`) throw new Error("Resend is down")
      return { success: true }
    })
    const run = await runHolidayGreetings(at("2090-12-25"))
    expect((run as { failedSteps: string[] }).failedSteps).toEqual(["christmas: 1 message failed to send"])
    expect(await row(h.id)).toMatchObject({ status: "sending", broadcast: { email_failed_count: 1 } })
    email.mockClear()
    email.mockResolvedValue({ success: true })
    await runHolidayGreetings(at("2090-12-25", "09:00"))
    expect(email.mock.calls.map((c) => c[0])).toEqual([`${owner}@example.com`])
    expect(await row(h.id)).toMatchObject({ status: "sent", broadcast: { email_failed_count: 0 } })
  })

  it("stops when it is switched off while sending", async () => {
    await holiday("christmas", "2090-12-25")
    expo.mockImplementation(async (messages: { to: string }[]) => {
      await flag(false)
      return { outcomes: messages.map((m) => ({ status: "queued", token: m.to, ticketId: `t_${Math.random()}` })), invalidTokens: [] }
    })
    const run = await runHolidayGreetings(at("2090-12-25"))
    expect(email).not.toHaveBeenCalled()
    expect((run as { failedSteps: string[] }).failedSteps.join()).toContain("switched off")
  })

  it("tells the team when a greeting sent on confirming loses messages", async () => {
    const today = new Date().toLocaleDateString("en-CA", { timeZone: "Africa/Nairobi" })
    await prisma.holidayGreeting.deleteMany({ where: { holiday_key: `custom_${tag}` } })
    const h = await holiday(`custom_${tag}`, today)
    // Other greetings near today in this database must not make it quiet.
    await prisma.holidayGreeting.updateMany({ where: { id: { not: h.id }, year: { lt: 2090 } }, data: { enabled: false } })
    expect(await claimHoliday(h.id, today)).toBe(true)
    expect(await claimHoliday(h.id, today)).toBe(false)
    email.mockRejectedValue(new Error("Resend is down"))
    await sendConfirmedHoliday(h.id)
    expect(adminEmail).toHaveBeenCalledWith(expect.stringContaining("didn't go out"), expect.any(String), "system")
    await prisma.holidayGreeting.delete({ where: { id: h.id } })
  })

  it("plans the coming 12 months once, and copies last year's changes", async () => {
    await Promise.all([planHolidays("2090-01-01"), planHolidays("2090-01-01")])
    const planned = await prisma.holidayGreeting.findMany({ where: { year: { gte: 2090 } } })
    expect(planned.find((r) => r.holiday_key === "new_year")).toMatchObject({ year: 2090 })
    expect(new Set(planned.map((r) => r.holiday_key)).size).toBe(planned.length)
    expect(planned.find((r) => r.holiday_key === "boxing_day")!.enabled).toBe(false)

    const christmas = planned.find((r) => r.holiday_key === "christmas")!
    await prisma.holidayGreeting.update({ where: { id: christmas.id }, data: { title: "Season's greetings", enabled: false, status: "skipped" } })
    await planHolidays("2090-12-24")
    expect(await prisma.holidayGreeting.count({ where: { holiday_key: "christmas", year: 2091 } })).toBe(0)
    await planHolidays("2090-12-27")
    expect(await prisma.holidayGreeting.findFirst({ where: { holiday_key: "christmas", year: 2091 } })).toMatchObject({ title: "Season's greetings", enabled: false, status: "planned" })
  })

  it("waits to plan next year's moon holiday until this year's can't be changed any more", async () => {
    const h = await holiday("eid_al_fitr", "2091-03-20", { year: 2091, title: "Edited late" })
    await planHolidays("2091-03-22")
    expect(await prisma.holidayGreeting.count({ where: { holiday_key: "eid_al_fitr", year: 2092 } })).toBe(0)
    await prisma.holidayGreeting.update({ where: { id: h.id }, data: { title: "Edited last" } })
    await planHolidays("2091-03-30")
    expect((await prisma.holidayGreeting.findFirst({ where: { holiday_key: "eid_al_fitr", year: 2092 } }))?.title).toBe("Edited last")
  })
})
