import { afterAll, beforeEach, describe, expect, it, vi } from "vitest"

import { AUDIT_ENTITY_TYPES, expectedHolidayDate, type HolidayGreetingDto, type HolidayListDto } from "@workspace/ops-contracts"

import { testDatabaseUrl } from "@/lib/test-database-url"

const access = vi.hoisted(() => vi.fn())
const audit = vi.hoisted(() => vi.fn())
const expo = vi.hoisted(() => vi.fn())
const email = vi.hoisted(() => vi.fn())
const contacts = vi.hoisted(() => vi.fn())
vi.mock("@/lib/api-utils", async () => ({ ...(await vi.importActual<object>("@/lib/api-utils")), requireOpsPermissionAccess: access }))
vi.mock("@/lib/audit", () => ({ auditFromOpsUser: audit }))
vi.mock("@/lib/push/expo-push", async () => ({ ...(await vi.importActual<object>("@/lib/push/expo-push")), sendExpoPushMessages: expo }))
vi.mock("@/lib/email/send-email", () => ({ sendEmail: email, sendAdminEmail: vi.fn() }))
vi.mock("@/lib/notifications/contacts", () => ({ resolveContacts: contacts }))
vi.mock("@/lib/realtime", async () => ({ ...(await vi.importActual<object>("@/lib/realtime")), publishLive: vi.fn() }))

import { runHolidayGreetings } from "@/lib/holidays/send-greetings"
import { prisma } from "@/lib/prisma"
import { addDays } from "@/lib/reports/period"

import { PATCH } from "./[id]/route"
import { POST as CONFIRM } from "./[id]/confirm/route"
import { GET as PREVIEW } from "./[id]/preview/route"
import { POST as SKIP } from "./[id]/skip/route"
import { GET, POST } from "./route"

const tag = `holr${Date.now()}`
const EID = expectedHolidayDate("eid_al_fitr", 2091)!
const owner = `${tag}_owner`

describe.skipIf(!testDatabaseUrl())("ops holidays", { timeout: 60_000 }, () => {
  const on = (day: string, time = "09:00") => vi.setSystemTime(new Date(`${day}T${time}:00Z`))
  const req = (body?: unknown) => new Request("http://localhost/v1/ops/holidays", { method: "POST", body: body === undefined ? undefined : JSON.stringify(body) })
  const at = (id: number | string) => ({ params: Promise.resolve({ id: String(id) }) })
  const list = async () => (await (await GET()).json()) as HolidayListDto
  const find = async (key: string) => (await list()).items.find((h) => h.holiday_key === key)!
  const flag = (enabled: boolean) =>
    prisma.platformFlag.upsert({
      where: { key: "holiday_greetings" },
      create: { key: "holiday_greetings", enabled, first_enabled_at: new Date(), updated_by_email: tag },
      update: { enabled, first_enabled_at: new Date() },
    })
  const clear = async () => {
    await prisma.holidayGreeting.deleteMany({ where: { year: { gte: 2090 } } })
    await prisma.announcementBroadcast.deleteMany({ where: { audience: "holiday" } })
    await prisma.notificationSend.deleteMany({ where: { kind: "holiday_greeting" } })
  }
  const custom = { name: "Founders' Day", date: addDays(EID, 30), channels: ["push"], audiences: ["driver"], title: "Hello", body: "Hello there" }

  beforeEach(async () => {
    vi.clearAllMocks()
    vi.useFakeTimers({ toFake: ["Date"] })
    vi.stubEnv("UNSUBSCRIBE_SECRET", "test-secret")
    on(addDays(EID, -10))
    access.mockResolvedValue({ access: { userId: "ops_1", email: "ops@admobihq.com" } })
    expo.mockImplementation(async (messages: { to: string }[]) => ({ outcomes: messages.map((m) => ({ status: "queued", token: m.to, ticketId: `t_${Math.random()}` })), invalidTokens: [] }))
    email.mockResolvedValue({ success: true })
    contacts.mockImplementation(async (_a: string, ids: string[]) => ({ contacts: new Map(ids.map((id) => [id, { firstName: "Amina", email: `${id}@example.com` }])), failed: new Set() }))
    await clear()
    await prisma.advertiserOrg.deleteMany({ where: { name: tag } })
    await prisma.advertiserOrg.create({ data: { name: tag, members: { create: { clerk_user_id: owner, is_owner: true } } } })
    await flag(true)
  })

  afterAll(async () => {
    vi.useRealTimers()
    vi.unstubAllEnvs()
    await clear()
    await prisma.customerNotification.deleteMany({ where: { clerk_user_id: owner } })
    await prisma.advertiserOrg.deleteMany({ where: { name: tag } })
    await prisma.platformFlag.update({ where: { key: "holiday_greetings" }, data: { enabled: false, first_enabled_at: null } })
    await prisma.$disconnect()
  })

  it("asks for the announcements permission on every route, and changes nothing without it", async () => {
    const eid = await find("eid_al_fitr")
    vi.clearAllMocks()
    access.mockResolvedValue({ error: new Response(null, { status: 403 }) })
    const answers = [await GET(), await POST(req(custom)), await PATCH(req({ title: "No" }), at(eid.id)), await CONFIRM(req({ date: EID }), at(eid.id)), await SKIP(req(), at(eid.id)), await PREVIEW(req(), at(eid.id))]
    expect(answers.map((a) => a.status)).toEqual([403, 403, 403, 403, 403, 403])
    expect(access.mock.calls).toEqual(Array(6).fill(["announcements"]))
    expect(audit).not.toHaveBeenCalled()
  })

  it("lists the coming 12 months, soonest first, and says when greetings are off", async () => {
    await flag(false)
    const { items, greetings_on } = await list()
    expect(greetings_on).toBe(false)
    expect(items.map((h) => h.date)).toEqual(items.map((h) => h.date).sort())
    expect(items.find((h) => h.holiday_key === "eid_al_fitr")).toMatchObject({
      date: EID, needs_confirmation: true, date_confirmed: false, confirm_range: { min: addDays(EID, -3), max: addDays(EID, 3) },
    })
    expect(items.find((h) => h.holiday_key === "christmas")).toMatchObject({ needs_confirmation: false, confirm_range: null, enabled: true })
  })

  it("changes wording with an audit entry, and refuses what couldn't be sent", async () => {
    const eid = await find("eid_al_fitr")
    const saved = await PATCH(req({ title: "Eid Mubarak to all" }), at(eid.id))
    expect(await saved.json()).toMatchObject({ title: "Eid Mubarak to all", body: eid.body, updated_by_email: "ops@admobihq.com" })
    expect(audit).toHaveBeenCalledTimes(1)
    expect(audit.mock.calls[0]![1]).toMatchObject({ entity_type: "holiday_greeting", entity_id: eid.id, metadata: { after: { title: "Eid Mubarak to all" } } })
    expect(AUDIT_ENTITY_TYPES).toContain(audit.mock.calls[0]![1].entity_type)

    expect((await PATCH(req({ email_subject: null }), at(eid.id))).status).toBe(400)
    expect((await PATCH(req({ email_subject: null, email_body: null, channels: ["in_app", "push"] }), at(eid.id))).status).toBe(200)
    expect((await PATCH(req({ date: addDays(EID, 1) }), at(eid.id))).status).toBe(400)
    expect((await PATCH(req({ name: "Other" }), at(eid.id))).status).toBe(400)
    expect((await PATCH(req({ title: "Hi {{name}}" }), at(eid.id))).status).toBe(400)
    expect((await PATCH(req({ title: "x" }), at(999999999))).status).toBe(404)
    expect((await PATCH(req({ title: "x" }), at("abc"))).status).toBe(400)
  })

  it("refuses an unlikely or past date, and one for a fixed holiday", async () => {
    const eid = await find("eid_al_fitr")
    for (const day of [addDays(EID, 4), addDays(EID, -4), "2090-01-01"]) expect((await CONFIRM(req({ date: day }), at(eid.id))).status).toBe(400)
    expect((await CONFIRM(req({ date: "2091-12-25" }), at((await find("christmas")).id))).status).toBe(400)
    expect((await find("eid_al_fitr")).date_confirmed).toBe(false)
    on(addDays(EID, 2))
    expect((await CONFIRM(req({ date: addDays(EID, 1) }), at(eid.id))).status).toBe(400)
    on(addDays(EID, 4))
    expect((await CONFIRM(req({ date: addDays(EID, 4) }), at(eid.id))).status).toBe(409)
  })

  it("saves a confirmed day for later without sending", async () => {
    const eid = await find("eid_al_fitr")
    expect(await (await CONFIRM(req({ date: addDays(EID, 1) }), at(eid.id))).json()).toMatchObject({ date: addDays(EID, 1), date_confirmed: true, status: "planned" })
    expect(email).not.toHaveBeenCalled()
    // It can still move while nothing has gone.
    expect(await (await CONFIRM(req({ date: EID }), at(eid.id))).json()).toMatchObject({ date: EID, status: "planned" })
  })

  it("sends once when today is confirmed, even pressed twice and with the daily job running too", async () => {
    const eid = await find("eid_al_fitr")
    on(EID)
    const answers = await Promise.all([CONFIRM(req({ date: EID }), at(eid.id)), CONFIRM(req({ date: EID }), at(eid.id)), runHolidayGreetings()])
    expect((answers[0] as Response).status === 200 || (answers[1] as Response).status === 200).toBe(true)
    await vi.waitFor(async () => expect((await prisma.holidayGreeting.findUniqueOrThrow({ where: { id: eid.id } })).status).toBe("sent"), 20_000)
    await runHolidayGreetings()
    expect(email.mock.calls.filter((c) => c[0] === `${owner}@example.com`)).toHaveLength(1)
    expect(await prisma.customerNotification.count({ where: { clerk_user_id: owner } })).toBe(1)
    expect(await prisma.announcementBroadcast.count({ where: { audience: "holiday" } })).toBe(1)
    // Nothing can be changed any more.
    for (const answer of [await PATCH(req({ title: "Late" }), at(eid.id)), await SKIP(req(), at(eid.id)), await CONFIRM(req({ date: EID }), at(eid.id))]) expect(answer.status).toBe(409)
  })

  it("only saves the day when greetings are switched off", async () => {
    const eid = await find("eid_al_fitr")
    on(EID)
    await flag(false)
    expect(await (await CONFIRM(req({ date: EID }), at(eid.id))).json()).toMatchObject({ date_confirmed: true, status: "planned" })
  })

  it("refuses an edit that read the greeting before it started sending", async () => {
    const eid = await find("eid_al_fitr")
    const real = prisma.holidayGreeting.updateMany
    // Sending starts between the read and the save.
    const spy = vi.spyOn(prisma.holidayGreeting, "updateMany").mockImplementationOnce((async (args: Parameters<typeof real>[0]) => {
      await prisma.holidayGreeting.update({ where: { id: eid.id }, data: { status: "sending" } })
      return real.call(prisma.holidayGreeting, args)
    }) as never)
    expect((await PATCH(req({ title: "Late" }), at(eid.id))).status).toBe(409)
    spy.mockRestore()
    expect(await prisma.holidayGreeting.findUnique({ where: { id: eid.id } })).toMatchObject({ title: eid.title, status: "sending" })
  })

  it("confirms in the night without waking anyone, and the morning run sends it", async () => {
    const eid = await find("eid_al_fitr")
    on(EID, "01:00")
    expect(await (await CONFIRM(req({ date: EID }), at(eid.id))).json()).toMatchObject({ date_confirmed: true, status: "planned" })
    expect(email).not.toHaveBeenCalled()
    on(EID, "05:00")
    await runHolidayGreetings()
    expect(await prisma.holidayGreeting.findUnique({ where: { id: eid.id } })).toMatchObject({ status: "sent" })
  })

  it("takes a picture from the library only, shows it in the preview, and can lose it again", async () => {
    const eid = await find("eid_al_fitr")
    const picture = await prisma.opsMediaAsset.create({ data: { name: tag, alt: "A crescent moon", url: `https://store.example.com/${tag}.png`, content_type: "image/png", size_bytes: 1, width: 1200, height: 600, created_by_email: tag } })
    try {
      const other = await PATCH(req({ image_url: "https://res.cloudinary.com/admobi/image/upload/org_12/creative.png" }), at(eid.id))
      expect(other.status).toBe(400)
      expect((await other.json()).error).toBe("Choose a picture from the library.")
      expect((await POST(req({ ...custom, image_url: "https://example.com/x.png" }))).status).toBe(400)
      expect(await find("eid_al_fitr")).toMatchObject({ image_url: null, image_alt: null })

      expect(await (await PATCH(req({ image_url: picture.url }), at(eid.id))).json()).toMatchObject({ image_url: picture.url, image_alt: "A crescent moon" })
      expect(audit.mock.calls.at(-1)![1]).toMatchObject({ summary: expect.stringContaining("picture") })
      expect((await (await PREVIEW(req(), at(eid.id))).json()).email_html).toMatch(/<img[^>]*alt="A crescent moon"/)
      // Changing something else keeps it, even one that is no longer known to us.
      await prisma.holidayGreeting.update({ where: { id: eid.id }, data: { image_url: "https://old.example.com/x.png", image_alt: "Old" } })
      expect(await (await PATCH(req({ title: "Eid" }), at(eid.id))).json()).toMatchObject({ title: "Eid", image_url: "https://old.example.com/x.png", image_alt: "Old" })
      expect(await (await PATCH(req({ image_url: null }), at(eid.id))).json()).toMatchObject({ image_url: null, image_alt: null })
      expect(await (await POST(req({ ...custom, image_url: picture.url }))).json()).toMatchObject({ image_url: picture.url, image_alt: "A crescent moon" })
    } finally {
      await prisma.opsMediaAsset.delete({ where: { id: picture.id } })
    }
  })

  it("skips one for this year", async () => {
    const eid = await find("eid_al_fitr")
    expect(await (await SKIP(req(), at(eid.id))).json()).toMatchObject({ status: "skipped", enabled: true })
    expect((await SKIP(req(), at(eid.id))).status).toBe(409)
    on(EID)
    expect((await CONFIRM(req({ date: EID }), at(eid.id))).status).toBe(409)
    await runHolidayGreetings()
    expect(email).not.toHaveBeenCalled()
  })

  it("adds a holiday once, for a day that hasn't come", async () => {
    await list()
    const added = await POST(req(custom))
    expect(added.status).toBe(201)
    const row = (await added.json()) as HolidayGreetingDto
    expect(row).toMatchObject({ holiday_key: "custom_founders-day", date: custom.date, needs_confirmation: false, enabled: true })
    expect((await POST(req(custom))).status).toBe(409)
    expect((await POST(req({ ...custom, name: "Today", date: addDays(EID, -10) }))).status).toBe(400)
    expect((await POST(req({ ...custom, name: "Far", date: addDays(EID, 400) }))).status).toBe(400)
    expect((await POST(req({ ...custom, name: "christmas day", date: "2091-12-25" }))).status).toBe(409)
    expect(await (await PATCH(req({ name: "Founders' Week", date: addDays(EID, 31) }), at(row.id))).json()).toMatchObject({ name: "Founders' Week", date: addDays(EID, 31) })
    expect((await PATCH(req({ date: addDays(EID, -11) }), at(row.id))).status).toBe(400)
  })

  it("says which greeting goes to the inbox only", async () => {
    await POST(req({ ...custom, name: "Day after", date: "2091-12-26", channels: ["push"], audiences: ["customer"] }))
    expect((await find("custom_day-after")).inbox_only_for).toBe("Christmas Day")
    expect((await find("christmas")).inbox_only_for).toBeNull()
  })

  it("previews the email and the people without sending", async () => {
    const eid = await find("eid_al_fitr")
    const preview = await (await PREVIEW(req(), at(eid.id))).json()
    expect(preview.people.customer).toBeGreaterThan(0)
    expect(preview.email_html).toContain("Hi Jordan,")
    expect((await (await PREVIEW(req(), at((await find("ramadan")).id))).json()).email_html).toBeNull()
    expect(email).not.toHaveBeenCalled()
  })

  it("switches one off and on with an audit entry, without confirming its date, and not once it is sent", async () => {
    const eid = await find("eid_al_fitr")
    expect(await (await PATCH(req({ enabled: false }), at(eid.id))).json()).toMatchObject({ enabled: false })
    expect(await (await PATCH(req({ enabled: true }), at(eid.id))).json()).toMatchObject({ enabled: true, date_confirmed: false })
    expect(audit.mock.calls.map((c) => c[1].summary)).toEqual([expect.stringMatching(/^Turned the Eid al-Fitr 2091 greeting off$/), expect.stringMatching(/ on$/)])
    for (const status of ["sending", "sent", "failed", "skipped"]) {
      await prisma.holidayGreeting.update({ where: { id: eid.id }, data: { status } })
      expect((await PATCH(req({ enabled: false }), at(eid.id))).status, status).toBe(409)
    }
  })

  it("repeats an added holiday every year only when asked, and stops when asked", async () => {
    const once = (await (await POST(req(custom))).json()) as HolidayGreetingDto
    expect(once.repeats_yearly).toBe(false)
    expect(await (await PATCH(req({ repeats_yearly: true }), at(once.id))).json()).toMatchObject({ repeats_yearly: true })
    expect((await PATCH(req({ repeats_yearly: false }), at((await find("christmas")).id))).status).toBe(400)
    expect(await find("christmas")).toMatchObject({ repeats_yearly: true })

    // Sent, and next year's planned. Stopping takes that one away.
    await prisma.holidayGreeting.update({ where: { id: once.id }, data: { status: "sent" } })
    on(addDays(custom.date, 2))
    const both = (await list()).items.filter((h) => h.holiday_key === once.holiday_key)
    expect(both.map((h) => h.year)).toEqual([once.year, once.year + 1])
    audit.mockClear()
    expect((await PATCH(req({ repeats_yearly: false }), at(once.id))).status).toBe(200)
    expect(audit).toHaveBeenCalledTimes(1)
    expect((await list()).items.filter((h) => h.holiday_key === once.holiday_key)).toHaveLength(1)

    // One the team has changed stays, and repeats again when this year's is switched back.
    await PATCH(req({ repeats_yearly: true }), at(once.id))
    const next = (await list()).items.find((h) => h.holiday_key === once.holiday_key && h.year === once.year + 1)!
    await PATCH(req({ title: "Kept" }), at(next.id))
    await PATCH(req({ repeats_yearly: false }), at(once.id))
    expect((await list()).items.find((h) => h.id === next.id)).toMatchObject({ title: "Kept", repeats_yearly: false })
    await PATCH(req({ repeats_yearly: true }), at(once.id))
    expect((await list()).items.find((h) => h.id === next.id)).toMatchObject({ title: "Kept", repeats_yearly: true })
  })

  it("keeps a repeating holiday going when one with the same name is added for one year only, and the other way round", async () => {
    const add = async (body: object) => (await (await POST(req({ ...custom, ...body }))).json()) as HolidayGreetingDto
    const yearly = await add({ repeats_yearly: true })
    on(custom.date)
    const once = await add({ date: `${yearly.year + 1}-01-05` })
    expect(once).toMatchObject({ name: yearly.name, year: yearly.year + 1, repeats_yearly: false })
    await prisma.holidayGreeting.update({ where: { id: yearly.id }, data: { status: "sent" } })
    on(addDays(custom.date, 2))
    expect((await list()).items.filter((h) => h.name === custom.name).map((h) => [h.date, h.repeats_yearly])).toEqual([
      [custom.date, true],
      [once.date, false],
      [custom.date.replace(String(yearly.year), String(yearly.year + 1)), true],
    ])
    // Pressed twice, it is still added once.
    expect((await POST(req({ ...custom, date: once.date }))).status).toBe(409)

    const first = await add({ name: "Team day", date: `${yearly.year + 1}-01-15` })
    const other = await add({ name: "Team day", date: addDays(custom.date, 10), repeats_yearly: true })
    await prisma.holidayGreeting.update({ where: { id: other.id }, data: { status: "sent" } })
    on(addDays(custom.date, 12))
    expect((await list()).items.filter((h) => h.name === "Team day").map((h) => h.repeats_yearly)).toEqual([true, first.repeats_yearly, true])
  })

  it.each([["with another change", { title: "Every year now" }], ["by itself", {}]])("keeps two one-year holidays with one name apart when the first becomes yearly %s", async (_, change) => {
    const add = async (body: object) => (await (await POST(req({ ...custom, ...body }))).json()) as HolidayGreetingDto
    const first = await add({})
    const second = await add({ date: `${first.year + 1}-01-15` })
    expect((await PATCH(req({ repeats_yearly: true, ...change }), at(first.id))).status).toBe(200)
    await prisma.holidayGreeting.update({ where: { id: first.id }, data: { status: "sent" } })
    on(addDays(custom.date, 2))
    expect((await list()).items.filter((h) => h.name === custom.name).map((h) => [h.date, h.repeats_yearly])).toEqual([
      [custom.date, true],
      [second.date, false],
      [custom.date.replace(String(first.year), String(first.year + 1)), true],
    ])
  })

  it("refuses one near next year's day of a yearly holiday, which isn't planned yet", async () => {
    const add = async (body: object) => POST(req({ ...custom, ...body }))
    const yearly = (await (await add({ repeats_yearly: true })).json()) as HolidayGreetingDto
    const other = (await (await add({ name: "Team day", date: addDays(custom.date, 20) })).json()) as HolidayGreetingDto
    on(custom.date)
    const next = custom.date.replace(String(yearly.year), String(yearly.year + 1))
    for (const days of [-3, -2]) {
      const refused = await add({ name: "founders day", date: addDays(next, days) })
      expect(refused.status, String(days)).toBe(409)
      expect((await refused.json()).error).toBe(`Founders' Day repeats every year, and comes next on ${next}.`)
    }
    expect((await PATCH(req({ name: "Founders Day", date: addDays(next, -2) }), at(other.id))).status).toBe(409)
    // One that no longer repeats is in nobody's way.
    await PATCH(req({ repeats_yearly: false }), at(yearly.id))
    expect((await add({ date: addDays(next, -2) })).status).toBe(201)
  })

  it("refuses one near next year's day of a listed holiday, which isn't planned yet either", async () => {
    on("2091-12-25")
    await list()
    expect((await POST(req({ ...custom, name: "Christmas", date: "2092-12-22" }))).status).toBe(409)
    expect((await POST(req({ ...custom, name: "Christmas", date: "2092-12-20" }))).status).toBe(201)
  })

  it("refuses a second holiday by nearly the same name, when adding, renaming or moving", async () => {
    await list()
    const add = async (body: object) => POST(req({ ...custom, ...body }))
    expect((await add({ name: "Christmas", date: "2091-12-25" })).status).toBe(409)
    expect((await add({ name: "eid al fitr", date: addDays(EID, 2) })).status).toBe(409)
    const row = (await (await add({ name: "Party", date: "2091-12-25" })).json()) as HolidayGreetingDto
    expect((await PATCH(req({ name: "Christmas  day" }), at(row.id))).status).toBe(409)
    const far = (await (await add({ name: "Christmas", date: "2091-07-25" })).json()) as HolidayGreetingDto
    expect((await PATCH(req({ date: "2091-12-26" }), at(far.id))).status).toBe(409)
    expect((await PATCH(req({ title: "Same name, same day" }), at(far.id))).status).toBe(200)
  })

  it("asks for the second Ramadan of a year until someone adds it", async () => {
    vi.spyOn(prisma.holidayGreeting, "createMany").mockResolvedValue({ count: 0 })
    try {
      on("2030-02-01")
      expect((await list()).to_add).toEqual([{ name: "Ramadan", date: "2030-12-26" }])
      const row = await prisma.holidayGreeting.create({ data: { ...custom, holiday_key: "custom_ramadan", name: "Ramadan", year: 2030, date: new Date("2030-12-27T00:00:00Z") } })
      expect((await list()).to_add).toEqual([])
      await prisma.holidayGreeting.delete({ where: { id: row.id } })
    } finally {
      vi.restoreAllMocks()
    }
  })

  it("says in the preview when emails can't go", async () => {
    const eid = await find("eid_al_fitr")
    expect((await (await PREVIEW(req(), at(eid.id))).json()).emails_held).toBe(false)
    vi.stubEnv("UNSUBSCRIBE_SECRET", "")
    expect((await (await PREVIEW(req(), at(eid.id))).json()).emails_held).toBe(true)
  })
})
