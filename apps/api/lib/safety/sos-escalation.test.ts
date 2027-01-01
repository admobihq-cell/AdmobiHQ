import { readFileSync, existsSync } from "node:fs"

import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest"

// lib/prisma loads .env.local, which holds real keys: nothing here may reach Resend, Expo or Upstash.
vi.mock("@/lib/load-env", () => ({}))
globalThis.fetch = async () => {
  throw new Error("No network in tests")
}

const send = vi.fn()
vi.mock("@vercel/queue", async () => ({ ...(await vi.importActual<object>("@vercel/queue")), send: (...a: unknown[]) => send(...a) }))

const memberships = vi.fn()
vi.mock("@clerk/nextjs/server", () => ({
  clerkClient: async () => ({ organizations: { getOrganizationMembershipList: () => memberships() } }),
}))

const staff = { userId: "ops_jane", email: "jane@admobihq.com", user: { firstName: "Jane", lastName: "Staffer" } }
let driverId = ""
vi.mock("@/lib/api-utils", async () => ({
  ...(await vi.importActual<object>("@/lib/api-utils")),
  requireOpsPermissionAccess: async () => ({ access: staff }),
  requireDriverAccess: async () => ({ access: { userId: driverId } }),
}))
const notifyDriver = vi.fn()
vi.mock("@/lib/driver/notify-driver", () => ({ notifyDriver: (...a: unknown[]) => notifyDriver(...a) }))
vi.mock("@/lib/driver/driver-clerk", () => ({
  getDriverEmail: async () => null,
}))
let background: Promise<unknown>[] = []
vi.mock("@/lib/finish-after-response", () => ({ finishAfterResponse: (work: Promise<unknown>) => void background.push(work) }))

import { GET as driverDetail, PATCH as driverPatch } from "@/app/v1/driver/sos/[id]/route"
import { GET as driverList, POST as driverFile } from "@/app/v1/driver/sos/route"
import { POST as opsReply } from "@/app/v1/safety-incidents/[id]/messages/route"
import { GET as opsDetail, PATCH as opsPatch } from "@/app/v1/safety-incidents/[id]/route"
import { GET as searchDrivers } from "@/app/v1/safety-incidents/drivers/route"
import { POST as opsLog } from "@/app/v1/safety-incidents/route"
import { POST as consume } from "@/app/api/queues/sos-escalation/route"
import { prisma } from "@/lib/prisma"
import { escalateIncident } from "@/lib/safety/escalate-incident"
import { SOS_ESCALATION_TOPIC, scheduleEscalation } from "@/lib/safety/escalation-queue"

it("vercel.json connects the topic to a consumer that exists", () => {
  const { functions } = JSON.parse(readFileSync("vercel.json", "utf8")) as { functions: Record<string, { experimentalTriggers: { topic: string }[] }> }
  const [file, config] = Object.entries(functions)[0]!
  expect(existsSync(file)).toBe(true)
  expect(config.experimentalTriggers[0]!.topic).toBe(SOS_ESCALATION_TOPIC)
  expect(typeof consume).toBe("function")
})

// Only ever the database given on the command line.
describe.skipIf(!process.env.DATABASE_URL)("SOS", () => {
  const tag = `sos-test-${Date.now()}`
  const ids: number[] = []
  let pushes: { to: string; title: string; body: string }[] = []
  let emails: { to: string | string[]; subject: string; html: string }[] = []
  let pushWorks = true
  let emailWorks = true

  const report = async (data: object = {}) => {
    // Filed 11 minutes ago, so both stages are due.
    const created_at = new Date(Date.now() - 11 * 60_000)
    const row = await prisma.safetyIncident.create({ data: { type: "accident", driver_name: tag, driver_clerk_user_id: driverId, created_at, ...data } })
    ids.push(row.id)
    return row.id
  }
  const read = (id: number) => prisma.safetyIncident.findUniqueOrThrow({ where: { id } })
  const ctx = (id: number) => ({ params: Promise.resolve({ id: String(id) }) })
  const body = (data: object, method = "POST") => new Request("http://x", { method, body: JSON.stringify(data) })
  const log = async (data: object) => {
    const res = await opsLog(body(data))
    const json = await res.json()
    if (json.id) ids.push(json.id)
    return { status: res.status, json }
  }
  const settle = async () => {
    await Promise.all(background)
    background = []
  }

  beforeEach(async () => {
    vi.clearAllMocks()
    background = []
    pushes = []
    emails = []
    pushWorks = emailWorks = true
    driverId = `${tag}-${Math.random()}`
    for (const level of ["log", "warn", "error"] as const) vi.spyOn(console, level).mockImplementation(() => {})
    vi.stubEnv("CLERK_ORG_ID", "org_1")
    vi.stubEnv("ADMIN_EMAIL", "inbox@admobihq.com")
    vi.stubGlobal("fetch", async (url: string, init: { body: string }) => {
      const sent = JSON.parse(init.body)
      if (url.includes("exp.host")) {
        if (!pushWorks) throw new Error("expo down")
        pushes.push(...sent)
        return Response.json({ data: sent.map((_: unknown, i: number) => ({ status: "ok", id: `${tag}-${Math.random()}-${i}` })) })
      }
      if (!emailWorks) throw new Error("resend down")
      emails.push(sent)
      return Response.json({ id: "1" })
    })
    memberships.mockResolvedValue({
      data: [["ann", "org:admin"], ["bob", "org:admin"], ["helper", "org:member"]].map(([userId, role]) => ({ role, publicUserData: { userId: `${tag}-${userId}`, identifier: `${userId}@admobihq.com` } })),
    })
    await prisma.opsPushToken.deleteMany({ where: { clerk_user_id: { startsWith: tag } } })
    await prisma.opsPushToken.createMany({ data: ["ann", "bob", "helper"].map((who) => ({ clerk_user_id: `${tag}-${who}`, expo_push_token: `${tag}-${who}` })) })
    await prisma.opsAlertPreference.createMany({
      data: [{ clerk_user_id: `${tag}-ann`, type: "safety", channel: "email", enabled: false }],
      skipDuplicates: true,
    })
  })
  // Alerts run on past the answer: let them finish inside the test that started them.
  afterEach(async () => {
    await settle()
    vi.unstubAllEnvs()
    vi.unstubAllGlobals()
  })
  afterAll(async () => {
    await prisma.safetyIncident.deleteMany({ where: { OR: [{ id: { in: ids } }, { driver_clerk_user_id: { startsWith: tag } }] } })
    await prisma.driverProfile.deleteMany({ where: { clerk_user_id: { startsWith: tag } } })
    await prisma.opsPushToken.deleteMany({ where: { clerk_user_id: { startsWith: tag } } })
    await prisma.opsAlertPreference.deleteMany({ where: { clerk_user_id: { startsWith: tag } } })
    await prisma.pushTicket.deleteMany({ where: { expo_push_token: { startsWith: tag } } })
    await prisma.$disconnect()
  })
  const rang = () => pushes.map((p) => p.to).filter((to) => to.startsWith(tag)).map((to) => to.slice(tag.length + 1)).sort()

  describe("escalation", () => {
    it("rings every ops phone at 3 minutes and notes it for the team only", async () => {
      const id = await report()
      expect(await escalateIncident({ incidentId: id, stage: "staff" })).toBe("alerted")
      expect(rang()).toEqual(["ann", "bob", "helper"])
      expect(pushes[0]!.body).toMatch(/no answer as of \d\d:\d\d/)
      expect((await read(id)).escalated_at).not.toBeNull()
      const notes = await prisma.safetyIncidentUpdate.findMany({ where: { incident_id: id } })
      expect(notes).toMatchObject([{ author_type: "system", internal_note: true }])
    })

    it("alerts every admin by phone and email at 10 minutes, even one who turned SOS emails off", async () => {
      const id = await report()
      await escalateIncident({ incidentId: id, stage: "admins" })
      expect(rang()).toEqual(["ann", "bob"])
      expect(emails).toHaveLength(1)
      expect([...emails[0]!.to].sort()).toEqual(["ann@admobihq.com", "bob@admobihq.com", "inbox@admobihq.com"])
      expect((await read(id)).admins_alerted_at).not.toBeNull()
    })

    it("alerts once when the same timer arrives twice, together or later", async () => {
      const id = await report()
      const results = await Promise.all([1, 2, 3].map(() => escalateIncident({ incidentId: id, stage: "admins" })))
      expect(results.sort()).toEqual(["alerted", "stopped", "stopped"])
      expect(await escalateIncident({ incidentId: id, stage: "admins" })).toBe("stopped")
      expect(emails).toHaveLength(1)
    })

    it.each([
      ["acknowledged", (id: number) => opsPatch(body({ status: "acknowledged" }, "PATCH"), ctx(id))],
      ["answered with a message", (id: number) => opsReply(body({ body: "We're calling you" }), ctx(id))],
      ["resolved", (id: number) => opsPatch(body({ status: "resolved", resolution: "Towed" }, "PATCH"), ctx(id))],
      ["cancelled by the driver", (id: number) => driverPatch(body({ status: "cancelled" }, "PATCH"), ctx(id))],
    ])("never escalates one that was %s", async (_name, act) => {
      const id = await report()
      expect((await act(id)).status).toBeLessThan(300)
      for (const stage of ["staff", "admins"] as const) expect(await escalateIncident({ incidentId: id, stage })).toBe("stopped")
      expect(pushes).toEqual([])
      expect(emails).toEqual([])
    })

    // @vercel/queue checks no signature: these headers are all it takes to run the handler.
    const forged = (message: object) =>
      new Request("http://x/api/queues/sos-escalation", {
        method: "POST",
        body: JSON.stringify(message),
        headers: {
          "content-type": "application/json",
          "ce-type": "com.vercel.queue.v2beta",
          "ce-vqsqueuename": SOS_ESCALATION_TOPIC,
          "ce-vqsconsumergroup": "x",
          "ce-vqsmessageid": "x",
          "ce-vqsreceipthandle": "x",
          "ce-vqsdeliverycount": "10",
        },
      })

    it("refuses a plain POST", async () => {
      const id = await report()
      expect((await consume(body({ incidentId: id, stage: "admins" }))).status).toBe(400)
      expect((await read(id)).admins_alerted_at).toBeNull()
    })

    it("a forged queue message can't ring anyone early or use up a stage", async () => {
      const id = await report({ created_at: new Date() })
      for (const stage of ["staff", "admins"]) await consume(forged({ incidentId: id, stage }))
      expect(await read(id)).toMatchObject({ escalated_at: null, admins_alerted_at: null })
      expect([...pushes, ...emails]).toEqual([])
      expect(console.error).toHaveBeenCalledWith(expect.stringContaining("GAVE UP"), expect.objectContaining({ message: expect.stringContaining("isn't due") }))

      // The real timers still work when their time comes.
      await prisma.safetyIncident.update({ where: { id }, data: { created_at: new Date(Date.now() - 181_000) } })
      await expect(escalateIncident({ incidentId: id, stage: "admins" })).rejects.toThrow("isn't due")
      expect(await escalateIncident({ incidentId: id, stage: "staff" })).toBe("alerted")
    })

    it("still escalates after a team note, which isn't an answer", async () => {
      const id = await report()
      await opsReply(body({ body: "Anyone know him?", internal_note: true }), ctx(id))
      expect(await escalateIncident({ incidentId: id, stage: "staff" })).toBe("alerted")
    })

    it("lets go when nobody could be alerted, so the next try alerts them", async () => {
      const id = await report()
      pushWorks = emailWorks = false
      await expect(escalateIncident({ incidentId: id, stage: "admins" })).rejects.toThrow("Nobody could be alerted")
      expect((await read(id)).admins_alerted_at).toBeNull()
      pushWorks = emailWorks = true
      expect(await escalateIncident({ incidentId: id, stage: "admins" })).toBe("alerted")
      expect(rang()).toEqual(["ann", "bob"])
    })

    it("counts as alerted when only one way worked, and doesn't repeat it", async () => {
      const id = await report()
      emailWorks = false
      expect(await escalateIncident({ incidentId: id, stage: "admins" })).toBe("alerted")
      expect(await escalateIncident({ incidentId: id, stage: "admins" })).toBe("stopped")
      expect(rang()).toEqual(["ann", "bob"])
    })

    it("rings every phone when the admins can't be looked up", async () => {
      memberships.mockRejectedValue(new Error("clerk down"))
      const id = await report()
      expect(await escalateIncident({ incidentId: id, stage: "admins" })).toBe("alerted")
      expect(rang()).toEqual(["ann", "bob", "helper"])
      expect(emails[0]!.to).toBe("inbox@admobihq.com")
    })
  })

  describe("the timer", () => {
    const incident = { id: 1, created_at: new Date() }

    it("sets 3 and 10 minutes, and one failing doesn't stop the other or throw", async () => {
      vi.stubEnv("VERCEL", "1")
      send.mockImplementation(async (_topic, message) => {
        if (message.stage === "staff") throw new Error("queue down")
      })
      await scheduleEscalation(incident)
      expect(send.mock.calls.filter(([, m]) => m.stage === "admins").map(([topic, , o]) => [topic, o.delaySeconds])).toEqual([["sos-escalation", 600]])
      expect(send.mock.calls.find(([, m]) => m.stage === "staff")![2].delaySeconds).toBe(180)
      expect(console.error).toHaveBeenCalledWith(expect.stringContaining("TIMER NOT SET"), expect.any(Error))
    })

    it("is skipped on a developer's computer, but never quietly in production", async () => {
      vi.stubEnv("VERCEL", "")
      await scheduleEscalation(incident)
      expect(send).not.toHaveBeenCalled()
      vi.stubEnv("NODE_ENV", "production")
      send.mockResolvedValue(undefined)
      await scheduleEscalation(incident)
      expect(send).toHaveBeenCalledTimes(2)
    })

    it("a driver's SOS is filed and answered before any alert, whatever breaks", async () => {
      vi.stubEnv("VERCEL", "1")
      let answerQueue = () => {}
      send.mockReturnValue(new Promise<void>((resolve) => (answerQueue = resolve)))
      pushWorks = emailWorks = false
      const res = await driverFile(body({ type: "medical", channel: "driver-mobile" }))
      expect(res.status).toBe(201)
      expect(await prisma.safetyIncident.count({ where: { driver_clerk_user_id: driverId } })).toBe(1)
      // The queue is still hanging: the answer above didn't wait for it.
      await vi.waitFor(() => expect(send).toHaveBeenCalledTimes(2))
      answerQueue()
    })
  })

  describe("logged by staff", () => {
    const request = (data: object = {}) => ({ client_request_id: crypto.randomUUID(), type: "accident", driver_name: tag, ...data })
    const profile = (data: object = {}) => prisma.driverProfile.create({ data: { clerk_user_id: driverId, full_name: `${tag} Kamau`, phone: "+254 712 345 678", ...data } })

    it("alerts everyone like one from the app, and says who logged it", async () => {
      const { status, json } = await log(request({ driver_phone: "0700111222", reported_place: "Museum Hill" }))
      expect(status).toBe(201)
      expect(json).toMatchObject({ status: "new", severity: "critical", logged_by_name: "Jane Staffer", reported_place: "Museum Hill", has_account: false, acknowledged_at: null })
      expect(JSON.stringify(json)).not.toMatch(/ops_jane|client_request_id/)
      await settle()
      expect(rang()).toEqual(["ann", "bob", "helper"])
      expect(emails[0]!.html).toContain("Museum Hill")
      expect(emails[0]!.html).toContain("Jane Staffer")
    })

    it("files one emergency for a double tap, and for a second try after a lost answer", async () => {
      const one = request({ driver_phone: "0700111333" })
      const both = await Promise.all([log(one), log(one)])
      const again = await log(one)
      expect(new Set([...both, again].map((r) => r.json.id)).size).toBe(1)
      expect([...both, again].map((r) => r.status).sort()).toEqual([200, 200, 201])
      await settle()
      expect(emails).toHaveLength(1)
    })

    it("shows the report a driver already has open, by account or number, until staff confirm", async () => {
      const driver = await profile({ phone: "0722 000 111" })
      const openId = await report({ driver_phone: "+254722000111" })
      const byAccount = await log(request({ driver_profile_id: driver.id }))
      expect([byAccount.status, byAccount.json.open_incident_id]).toEqual([409, openId])
      const byNumber = await log(request({ driver_phone: "0722-000-111" }))
      expect([byNumber.status, byNumber.json.open_incident_id]).toEqual([409, openId])
      const confirmed = await log(request({ driver_profile_id: driver.id, driver_name: undefined, confirmed: true }))
      expect(confirmed.status).toBe(201)
      expect(confirmed.json).toMatchObject({ has_account: true, driver_name: `${tag} Kamau` })
    })

    it("refuses an unknown driver, and nobody to call", async () => {
      expect((await log(request({ driver_profile_id: 2_000_000_000 }))).status).toBe(404)
      expect((await log(request({ driver_name: " " }))).status).toBe(400)
    })

    it("finds a driver by name or any way of writing their number", async () => {
      const driver = await profile({ phone: "+254 733 987 654" })
      const openId = await report()
      for (const q of [`${tag} kam`, "0733987654", "733 987", "+254733987654"]) {
        const { items } = await (await searchDrivers(new Request(`http://x?q=${encodeURIComponent(q)}`))).json()
        expect(items).toContainEqual({ driver_profile_id: driver.id, name: `${tag} Kamau`, phone: "+254 733 987 654", open_incident_id: openId })
      }
      expect((await (await searchDrivers(new Request("http://x?q=0"))).json()).items).toEqual([])
    })

    it("never shows the driver who logged it, or the escalation", async () => {
      const driver = await profile()
      const { json } = await log(request({ driver_profile_id: driver.id, driver_name: undefined }))
      await prisma.safetyIncident.update({ where: { id: json.id }, data: { created_at: new Date(Date.now() - 11 * 60_000) } })
      await escalateIncident({ incidentId: json.id, stage: "staff" })
      await escalateIncident({ incidentId: json.id, stage: "admins" })
      const seen = (await (await driverDetail(new Request("http://x"), ctx(json.id))).text()) + (await (await driverList()).text())
      expect(seen).toContain(`"id":${json.id}`)
      expect(seen).not.toMatch(/Jane|Staffer|jane@|ops_jane|logged_by|escalated|admins_alerted|No answer after/)
      const ops = await (await opsDetail(new Request("http://x"), ctx(json.id))).json()
      expect(ops).toMatchObject({ logged_by_name: "Jane Staffer", escalated_at: expect.any(String), admins_alerted_at: expect.any(String) })
    })

    it("refuses a reply nobody would get, and keeps the clock running", async () => {
      const id = await report({ driver_clerk_user_id: null })
      expect((await opsReply(body({ body: "Hello" }), ctx(id))).status).toBe(400)
      expect((await opsReply(body({ body: "Called, no answer", internal_note: true }), ctx(id))).status).toBe(201)
      expect((await read(id)).acknowledged_at).toBeNull()
    })
  })

  it("a reply acknowledges once, and tells the driver once", async () => {
    const id = await report()
    await opsReply(body({ body: "On our way" }), ctx(id))
    const first = await read(id)
    expect(first).toMatchObject({ status: "acknowledged", acknowledged_by_email: "jane@admobihq.com" })
    await opsReply(body({ body: "Nearly there" }), ctx(id))
    expect((await read(id)).acknowledged_at).toEqual(first.acknowledged_at)
    expect(notifyDriver.mock.calls.map(([, n]) => n.type)).toEqual(["sos_message", "sos_message"])
  })

  it("a report that has been seen can't go back to new", async () => {
    const id = await report()
    await opsPatch(body({ status: "in_progress" }, "PATCH"), ctx(id))
    expect((await opsPatch(body({ status: "new" }, "PATCH"), ctx(id))).status).toBe(400)
    expect((await read(id)).status).toBe("in_progress")
  })
})
