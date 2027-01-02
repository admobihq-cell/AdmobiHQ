import { afterAll, beforeEach, describe, expect, it, vi } from "vitest"

import { testDatabaseUrl } from "@/lib/test-database-url"

const userIds = vi.hoisted(() => ({ customer: "", driver: "" }))
vi.mock("@/lib/api-utils", async () => ({
  ...(await vi.importActual<typeof import("@/lib/api-utils")>("@/lib/api-utils")),
  requireCustomerAccess: async () => (userIds.customer ? { access: { userId: userIds.customer } } : { error: new Response("{}", { status: 403 }) }),
  requireDriverAccess: async () => (userIds.driver ? { access: { userId: userIds.driver } } : { error: new Response("{}", { status: 401 }) }),
}))

const checkRateLimit = vi.hoisted(() => vi.fn())
vi.mock("@/lib/rate-limit", () => ({ checkRateLimit }))

import * as customer from "@/app/v1/customer/notification-preferences/route"
import * as driver from "@/app/v1/driver/notification-preferences/route"
import { unsubscribePageUrl, unsubscribeToken } from "@/lib/notifications/unsubscribe"
import { prisma } from "@/lib/prisma"

import { GET, POST } from "./route"

const tag = `up${Date.now()}`
let n = 0
let user = ""
const saved = () => prisma.notificationPreference.findMany({ where: { clerk_user_id: user }, orderBy: [{ type: "asc" }, { channel: "asc" }] })
const open = (token: string, accept = "application/json") => GET(new Request("http://localhost", { headers: { accept } }), { params: Promise.resolve({ token }) })
const press = (token: string) =>
  POST(
    new Request("http://localhost", { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" }, body: "List-Unsubscribe=One-Click" }),
    { params: Promise.resolve({ token }) },
  )
const patch = (route: typeof customer | typeof driver, body: unknown) => route.PATCH(new Request("http://localhost", { method: "PATCH", body: JSON.stringify(body) }))

describe.skipIf(!testDatabaseUrl())("notification choices", { timeout: 30_000 }, () => {
  beforeEach(() => {
    checkRateLimit.mockReset().mockResolvedValue(null)
    vi.stubEnv("UNSUBSCRIBE_SECRET", "test-secret")
    n += 1
    user = `${tag}_${n}`
    userIds.customer = userIds.driver = user
  })
  afterAll(async () => {
    vi.unstubAllEnvs()
    await prisma.notificationPreference.deleteMany({ where: { clerk_user_id: { startsWith: tag } } })
  })

  describe("the unsubscribe link", () => {
    const token = (type: "win_back" | "weekly_summary" = "win_back") => unsubscribeToken({ audience: "customer", clerkUserId: user, type })!

    it("changes nothing when opened, by a program or a browser", async () => {
      const res = await open(token())
      expect(res.status).toBe(200)
      expect(res.headers.get("cache-control")).toBe("no-store")
      expect(await res.json()).toEqual({ type: "win_back", label: "Reminders to advertise again", subscribed: true, inSettings: expect.any(Boolean) })

      const page = await open(token(), "text/html,application/xhtml+xml")
      expect(page.status).toBe(302)
      expect(page.headers.get("location")).toBe(unsubscribePageUrl(token()))
      expect(await saved()).toEqual([])
    })

    it("turns off that email only, and pressing twice is fine", async () => {
      const replies = await Promise.all([press(token()), press(token())])
      replies.push(await press(token()))
      for (const res of replies) {
        expect(res.status).toBe(200)
        expect(await res.json()).toMatchObject({ type: "win_back", subscribed: false })
      }
      expect(await saved()).toMatchObject([{ audience: "customer", type: "win_back", channel: "email", enabled: false }])
      expect(await (await open(token())).json()).toMatchObject({ subscribed: false })
    })

    it("says whether settings has a switch for it, which it hasn't while ops has that feature off", async () => {
      const inSettings = async (link: string) => (await (await open(link)).json()).inSettings
      const launched = vi.spyOn(prisma.platformFlag, "findUnique")
      try {
        launched.mockResolvedValue(null)
        expect(await inSettings(token())).toBe(false)
        expect((await (await press(token())).json()).inSettings).toBe(false)
        // Product news has no feature switch.
        expect(await inSettings(unsubscribeToken({ audience: "customer", clerkUserId: user, type: "product_news" })!)).toBe(true)
        launched.mockResolvedValue({ enabled: true, first_enabled_at: new Date() } as never)
        expect(await inSettings(token())).toBe(true)
      } finally {
        launched.mockRestore()
      }
    })

    it("still says it's off when settings can't be read after saving", async () => {
      const log = vi.spyOn(console, "error").mockImplementation(() => {})
      const launched = vi.spyOn(prisma.platformFlag, "findUnique").mockRejectedValue(new Error("no database"))
      try {
        const res = await press(token())
        expect(res.status).toBe(200)
        expect(await res.json()).toMatchObject({ subscribed: false, inSettings: false })
        expect(await saved()).toMatchObject([{ type: "win_back", channel: "email", enabled: false }])
      } finally {
        launched.mockRestore()
        log.mockRestore()
      }
    })

    it("shows one that is off unless chosen as off", async () => {
      expect(await (await open(token("weekly_summary"))).json()).toMatchObject({ subscribed: false })
    })

    it("limits each link by itself, whatever address it is pressed from, and changes nothing over the limit", async () => {
      const busy = `customer:${user}:win_back`
      checkRateLimit.mockImplementation(async (_req: Request, _bucket: string, { identifier }: { identifier?: string }) =>
        identifier === busy ? Response.json({ error: "Too many requests" }, { status: 429 }) : null,
      )
      expect([(await open(token())).status, (await press(token())).status]).toEqual([429, 429])
      expect(await saved()).toEqual([])

      const driverLink = unsubscribeToken({ audience: "driver", clerkUserId: user, type: "product_news" })!
      for (const other of [token("weekly_summary"), driverLink]) expect((await press(other)).status).toBe(200)
      expect(checkRateLimit.mock.calls.map(([, , rule]) => rule.identifier)).toEqual([busy, busy, `customer:${user}:weekly_summary`, `driver:${user}:product_news`])
    })

    it("is not found when we didn't make it", async () => {
      for (const act of [open, press]) expect((await act(`${token()}x`)).status).toBe(404)
      expect(await saved()).toEqual([])
    })
  })

  describe("settings", () => {
    it("starts from the defaults, and saves one switch at a time", async () => {
      const first = (await (await customer.GET()).json()).preferences as { type: string; push: boolean | null; email: boolean | null }[]
      expect(first).toHaveLength(8)
      expect(first.find((p) => p.type === "weekly_summary")).toEqual({ type: "weekly_summary", push: null, email: false })
      expect(first.find((p) => p.type === "product_news")).toEqual({ type: "product_news", push: true, email: true })

      const res = await patch(customer, { type: "product_news", channel: "push", enabled: false })
      expect(res.status).toBe(200)
      expect((await res.json()).preferences).toContainEqual({ type: "product_news", push: false, email: true })
      await patch(customer, { type: "product_news", channel: "push", enabled: true })
      expect(await saved()).toMatchObject([{ channel: "push", enabled: true }])
    })

    it("keeps a driver's choices apart, and offers only theirs", async () => {
      const { preferences } = await (await patch(driver, { type: "product_news", channel: "email", enabled: false })).json()
      expect(preferences).toEqual([
        { type: "product_news", push: true, email: false },
        { type: "holiday_greetings", push: true, email: true },
      ])
      expect((await (await customer.GET()).json()).preferences).toContainEqual({ type: "product_news", push: true, email: true })
    })

    it("refuses what can't be turned off, and what they never get", async () => {
      for (const type of ["payment_received", "role_changed", "sos_message", "nonsense"]) {
        expect((await patch(customer, { type, channel: "email", enabled: false })).status).toBe(400)
      }
      expect((await patch(customer, { type: "win_back", channel: "push", enabled: false })).status).toBe(400)
      expect((await patch(driver, { type: "win_back", channel: "email", enabled: false })).status).toBe(400)
      expect(await saved()).toEqual([])
    })

    it("needs a sign-in", async () => {
      userIds.customer = userIds.driver = ""
      const body = { type: "product_news", channel: "email", enabled: false }
      expect([(await customer.GET()).status, (await patch(customer, body)).status]).toEqual([403, 403])
      expect([(await driver.GET()).status, (await patch(driver, body)).status]).toEqual([401, 401])
    })
  })
})
