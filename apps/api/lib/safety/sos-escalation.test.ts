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
import { MAX_ESCALATION_TRIES, SOS_ESCALATION_TOPIC, escalationRetrySeconds, scheduleEscalation } from "@/lib/safety/escalation-queue"

it("vercel.json connects the topic to a consumer that exists", () => {
  const { functions } = JSON.parse(readFileSync("vercel.json", "utf8")) as { functions: Record<string, { experimentalTriggers: { topic: string; maxDeliveries: number }[] }> }
  const [file, config] = Object.entries(functions)[0]!
  expect(existsSync(file)).toBe(true)
  expect(config.experimentalTriggers[0]!.topic).toBe(SOS_ESCALATION_TOPIC)
  // A crash on our last try must still get another delivery.
  expect(config.experimentalTriggers[0]!.maxDeliveries).toBeGreaterThan(MAX_ESCALATION_TRIES)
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
  /** How many calls to Resend fail before one works. */
  let emailFailures = 0
  let emailKeys: string[] = []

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
    emailFailures = 0
    emailKeys = []
    send.mockReset()
    driverId = `${tag}-${Math.random()}`
    for (const level of ["log", "warn", "error"] as const) vi.spyOn(console, level).mockImplementation(() => {})
    vi.stubEnv("CLERK_ORG_ID", "org_1")
    vi.stubEnv("ADMIN_EMAIL", "inbox@admobihq.com")
    vi.stubGlobal("fetch", async (url: string, init: { body: string; headers: Record<string, string> }) => {
      const sent = JSON.parse(init.body)
      if (url.includes("exp.host")) {
        if (!pushWorks) throw new Error("expo down")
        pushes.push(...sent)
        return Response.json({ data: sent.map((_: unknown, i: number) => ({ status: "ok", id: `${tag}-${Math.random()}-${i}` })) })
      }
      emailKeys.push(init.headers["Idempotency-Key"]!)
      if (!emailWorks || emailFailures-- > 0) throw new Error("resend down")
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
    vi.useRealTimers()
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
      const results = await Promise.allSettled([1, 2, 3].map(() => escalateIncident({ incidentId: id, stage: "admins" })))
      // The others come back later: the first one could still fail.
      expect(results.filter((r) => r.status === "fulfilled" && r.value === "alerted")).toHaveLength(1)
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
    const forged = (message: object, headers: object = {}) =>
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
          ...headers,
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

    it("at 3 minutes one way of reaching people is enough", async () => {
      const id = await report()
      emailWorks = false
      expect(await escalateIncident({ incidentId: id, stage: "staff" })).toBe("alerted")
      expect(await escalateIncident({ incidentId: id, stage: "staff" })).toBe("stopped")
    }, 20_000)

    it("at 10 minutes phones alone aren't enough: it comes back until the email is accepted", async () => {
      const id = await report()
      emailWorks = false
      await expect(escalateIncident({ incidentId: id, stage: "admins" })).rejects.toThrow("email")
      expect(rang()).toEqual(["ann", "bob"])
      expect((await read(id)).admins_alerted_at).toBeNull()
      emailWorks = true
      expect(await escalateIncident({ incidentId: id, stage: "admins" })).toBe("alerted")
      expect(emails).toHaveLength(1)
    }, 20_000)

    it("tries a failed email again in the same run, under the same key", async () => {
      const id = await report()
      emailFailures = 3
      expect(await escalateIncident({ incidentId: id, stage: "admins" })).toBe("alerted")
      expect(emailKeys).toHaveLength(4)
      expect(new Set(emailKeys).size).toBe(1)
    }, 20_000)

    it("at 10 minutes the email alone isn't enough when admins have phones, and isn't sent twice", async () => {
      const id = await report()
      pushWorks = false
      await expect(escalateIncident({ incidentId: id, stage: "admins" })).rejects.toThrow("phone")
      expect((await read(id)).admins_alerted_at).toBeNull()
      pushWorks = true
      // A minute later, as the queue would.
      vi.setSystemTime(Date.now() + 61_000)
      expect(await escalateIncident({ incidentId: id, stage: "admins" })).toBe("alerted")
      expect(rang()).toEqual(["ann", "bob"])
      // Resend sends one email per key, and refuses a key that comes with different content.
      expect(new Set(emailKeys).size).toBe(1)
      expect(emails[1]).toEqual(emails[0])
    })

    it("gives each run a last email try under a key of its own, which no earlier refusal can block", async () => {
      const id = await report()
      emailWorks = false
      const runs: string[][] = []
      for (let run = 0; run < 2; run++) {
        emailKeys = []
        await expect(escalateIncident({ incidentId: id, stage: "admins" })).rejects.toThrow("email")
        runs.push([...new Set(emailKeys)])
      }
      const [first, second] = runs as [string[], string[]]
      expect([first.length, second.length]).toEqual([2, 2])
      expect(second[0]).toBe(first[0])
      expect(second[1]).not.toBe(first[1])
    }, 20_000)

    it("sends the email when the check for an answer hangs", async () => {
      const id = await report()
      emailFailures = 2
      const spy = vi.spyOn(prisma.safetyIncident, "count").mockReturnValue(new Promise(() => {}) as never)
      try {
        expect(await escalateIncident({ incidentId: id, stage: "admins" })).toBe("alerted")
      } finally {
        spy.mockRestore()
      }
      expect(emails).toHaveLength(1)
    }, 12_000)

    it("on the last try, failing to count the phones doesn't undo an accepted email", async () => {
      const id = await report()
      pushWorks = false
      const spy = vi.spyOn(prisma.opsPushToken, "count").mockRejectedValue(new Error("db down"))
      try {
        expect(await escalateIncident({ incidentId: id, stage: "admins" }, { lastTry: true })).toBe("alerted")
      } finally {
        spy.mockRestore()
      }
      expect((await read(id)).admins_alerted_at).not.toBeNull()
    })

    it("uses a new key when the email goes to other people, so the admins aren't skipped", async () => {
      const id = await report()
      memberships.mockRejectedValueOnce(new Error("clerk down"))
      await expect(escalateIncident({ incidentId: id, stage: "admins" })).rejects.toThrow("looked up")
      expect(await escalateIncident({ incidentId: id, stage: "admins" })).toBe("alerted")
      expect(new Set(emailKeys).size).toBe(2)
    })

    it.each([MAX_ESCALATION_TRIES, MAX_ESCALATION_TRIES + 1])("on delivery %i the email is enough, and the log says no phone was reached", async (delivery) => {
      const id = await report()
      pushWorks = false
      await consume(forged({ incidentId: id, stage: "admins" }, { "ce-vqsdeliverycount": String(delivery) }))
      expect((await read(id)).admins_alerted_at).not.toBeNull()
      expect(console.error).toHaveBeenCalledWith(expect.stringContaining("NO ADMIN PHONE REACHED"))
    })

    it("stops trying the email once somebody answers", async () => {
      const id = await report()
      emailWorks = false
      const run = escalateIncident({ incidentId: id, stage: "admins" })
      await vi.waitFor(() => expect(emailKeys.length).toBeGreaterThan(0))
      await prisma.safetyIncident.update({ where: { id }, data: { acknowledged_at: new Date(), status: "acknowledged" } })
      emailWorks = true
      expect(await run).toBe("stopped")
      expect(emails).toEqual([])
      expect((await read(id)).admins_alerted_at).toBeNull()
    })

    it("says why every time a try fails, not only the last", async () => {
      const id = await report({ created_at: new Date() })
      await consume(forged({ incidentId: id, stage: "staff" }, { "ce-vqsdeliverycount": "1" }))
      expect(console.warn).toHaveBeenCalledWith(expect.stringContaining("try 1"), expect.objectContaining({ message: expect.stringContaining("isn't due") }))
    })

    it("at 10 minutes the email is enough when no admin has the app", async () => {
      await prisma.opsPushToken.deleteMany({ where: { clerk_user_id: { in: [`${tag}-ann`, `${tag}-bob`] } } })
      expect(await escalateIncident({ incidentId: await report(), stage: "admins" })).toBe("alerted")
      expect(rang()).toEqual([])
    })

    it("leaves out an admin without a company address, who can't open ops", async () => {
      memberships.mockResolvedValue({
        data: [["ann", "ann@admobihq.com"], ["bob", "bob@example.com"]].map(([who, identifier]) => ({ role: "org:admin", publicUserData: { userId: `${tag}-${who}`, identifier } })),
      })
      await escalateIncident({ incidentId: await report(), stage: "admins" })
      expect(rang()).toEqual(["ann"])
      expect([...emails[0]!.to].sort()).toEqual(["ann@admobihq.com", "inbox@admobihq.com"])
    })

    it("comes back when the admins can't be looked up, and settles for everyone on the last delivery", async () => {
      memberships.mockRejectedValue(new Error("clerk down"))
      const id = await report()
      await consume(forged({ incidentId: id, stage: "admins" }, { "ce-vqsdeliverycount": "1" }))
      expect((await read(id)).admins_alerted_at).toBeNull()
      // Nobody waits seven minutes for Clerk: whoever can be reached is alerted on every try.
      expect(rang()).toEqual(["ann", "bob", "helper"])
      pushes = []
      emails = []
      await consume(forged({ incidentId: id, stage: "admins" }, { "ce-vqsdeliverycount": String(MAX_ESCALATION_TRIES) }))
      expect((await read(id)).admins_alerted_at).not.toBeNull()
      expect(rang()).toEqual(["ann", "bob", "helper"])
      expect(emails[0]!.to).toBe("inbox@admobihq.com")
      expect(console.error).toHaveBeenCalledWith(expect.stringContaining("ADMINS NOT FOUND"))
    }, 20_000)

    describe("a stage somebody claimed and never finished", () => {
      const claimed = (secondsAgo: number) => report({ admins_alerted_at: new Date(Date.now() - secondsAgo * 1000) })

      it("comes back while the claim is fresh, and takes over once the other run must be dead", async () => {
        const id = await claimed(60)
        await expect(escalateIncident({ incidentId: id, stage: "admins" })).rejects.toThrow("hasn't finished")
        expect(emails).toEqual([])
        await prisma.safetyIncident.update({ where: { id }, data: { admins_alerted_at: new Date(Date.now() - 320_000) } })
        expect(await escalateIncident({ incidentId: id, stage: "admins" })).toBe("alerted")
        expect(await escalateIncident({ incidentId: id, stage: "admins" })).toBe("stopped")
        expect(emails).toHaveLength(1)
      })

      it("doesn't wait on the last delivery, which has no next time", async () => {
        const id = await claimed(60)
        expect(await escalateIncident({ incidentId: id, stage: "admins" }, { lastTry: true })).toBe("alerted")
      })

      it("only one of two takes it over", async () => {
        const id = await claimed(320)
        await Promise.allSettled([1, 2].map(() => escalateIncident({ incidentId: id, stage: "admins" })))
        expect(emails).toHaveLength(1)
      })

      it("is left alone once somebody answered", async () => {
        const id = await claimed(60)
        await opsPatch(body({ status: "acknowledged" }, "PATCH"), ctx(id))
        expect(await escalateIncident({ incidentId: id, stage: "admins" })).toBe("stopped")
      })

      it("survives a release that fails", async () => {
        const id = await report()
        pushWorks = emailWorks = false
        const real = prisma.safetyIncident.updateMany.bind(prisma.safetyIncident)
        const spy = vi.spyOn(prisma.safetyIncident, "updateMany").mockImplementation(((args: Parameters<typeof real>[0]) =>
          (args.data as { admins_alerted_at?: Date | null }).admins_alerted_at === null ? Promise.reject(new Error("db down")) : real(args)) as never)
        await expect(escalateIncident({ incidentId: id, stage: "admins" })).rejects.toThrow()
        spy.mockRestore()
        pushWorks = emailWorks = true
        expect((await read(id)).admins_alerted_at).not.toBeNull()
        await expect(escalateIncident({ incidentId: id, stage: "admins" })).rejects.toThrow("hasn't finished")
        await prisma.safetyIncident.update({ where: { id }, data: { admins_alerted_at: new Date(Date.now() - 320_000) } })
        expect(await escalateIncident({ incidentId: id, stage: "admins" })).toBe("alerted")
      }, 20_000)

      it("the retries go on for longer than a dead run keeps its claim", () => {
        const waits = Array.from({ length: MAX_ESCALATION_TRIES - 1 }, (_, i) => escalationRetrySeconds(i + 1))
        expect(waits.reduce((a, b) => a + b)).toBeGreaterThan(315)
      })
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

    it("the timer is set before the driver is told it's filed", async () => {
      vi.stubEnv("VERCEL", "1")
      let set = 0
      send.mockImplementation(async () => {
        await new Promise((resolve) => setTimeout(resolve, 300))
        set++
      })
      expect((await driverFile(body({ type: "medical", channel: "driver-mobile" }))).status).toBe(201)
      expect(set).toBe(2)
    })

    it("a hanging queue holds the answer up for 2 seconds at most, whatever else breaks", async () => {
      vi.stubEnv("VERCEL", "1")
      let answerQueue = () => {}
      send.mockReturnValue(new Promise<void>((resolve) => (answerQueue = resolve)))
      pushWorks = emailWorks = false
      const started = Date.now()
      const res = await driverFile(body({ type: "medical", channel: "driver-mobile" }))
      expect(res.status).toBe(201)
      expect(Date.now() - started).toBeLessThan(3_500)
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

    it("a second try makes sure the timer is set, in case the first one died", async () => {
      const one = request({ driver_phone: "0700111444" })
      const { json } = await log(one)
      await settle()
      vi.stubEnv("VERCEL", "1")
      expect((await log(one)).status).toBe(200)
      const { created_at } = await read(json.id)
      expect(send.mock.calls.map(([, , o]) => o.idempotencyKey).sort()).toEqual(["admins", "staff"].map((stage) => `sos-${json.id}-${created_at.getTime()}-${stage}`))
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
