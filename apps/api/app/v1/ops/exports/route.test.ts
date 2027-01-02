import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest"

import type { ListFilters, OpsListKey } from "@workspace/ops-contracts"

import { testDatabaseUrl } from "@/lib/test-database-url"

let permissions: string[] = []
let isAdmin = false
vi.mock("@/lib/api-utils", async () => {
  const actual = await vi.importActual<typeof import("@/lib/api-utils")>("@/lib/api-utils")
  const access = { userId: "ops_export", email: "ops-export@admobihq.com" }
  return {
    ...actual,
    requireOpsPermissionAccess: vi.fn(async (permission: string) =>
      isAdmin || permissions.includes(permission) ? { access } : { error: actual.jsonError("Forbidden", 403) },
    ),
    requireOpsAdminAccess: vi.fn(async () => (isAdmin ? { access } : { error: actual.jsonError("Forbidden", 403) })),
  }
})

const limit = vi.hoisted(() => vi.fn<(...args: unknown[]) => Promise<Response | null>>(async () => null))
vi.mock("@/lib/rate-limit", () => ({ checkRateLimit: limit }))

const people = vi.hoisted(() => ({ getUserList: vi.fn() }))
vi.mock("@/lib/driver/driver-clerk", async () => ({
  ...(await vi.importActual<object>("@/lib/driver/driver-clerk")),
  driverClerkClient: { users: people },
}))

const TAG = "export-test"
const ask = async (list: OpsListKey, filters: ListFilters = {}, format = "csv") => {
  const { POST } = await import("./route")
  return POST(new Request("http://localhost/v1/ops/exports", { method: "POST", body: JSON.stringify({ list, filters, format }) }))
}

describe.skipIf(!testDatabaseUrl())("POST /v1/ops/exports", () => {
  let prisma: typeof import("@/lib/prisma").prisma
  const wipe = async () => {
    await prisma.lead.deleteMany({ where: { email: { contains: TAG } } })
    await prisma.campaign.deleteMany({ where: { contact_email: { contains: TAG } } })
    await prisma.auditEvent.deleteMany({ where: { actor_user_id: "ops_export" } })
    await prisma.accountRestriction.deleteMany({ where: { subject_id: { startsWith: TAG } } })
  }
  const audits = () => prisma.auditEvent.findMany({ where: { actor_user_id: "ops_export" } })

  beforeAll(async () => {
    prisma = (await import("@/lib/prisma")).prisma
    await wipe()
    // 130 in one moment: more than a page, and nothing but the id to tell them apart.
    const created_at = new Date("2026-06-01T09:00:00Z")
    await prisma.lead.createMany({
      data: Array.from({ length: 130 }, (_, i) => ({
        contact_name: i === 0 ? "=HYPERLINK(1)" : i === 1 ? "Zoë" : `Person ${i}`,
        email: `lead${i}@${TAG}.test`,
        company_name: TAG,
        audience: "campaign",
        status: i < 120 ? "new" : "won",
        created_at,
      })),
    })
    const campaign = { contact_email: `c@${TAG}.test`, objective: "awareness" }
    await prisma.campaign.createMany({
      data: [
        { ...campaign, name: "Draft one", status: "draft", market: "Westlands" },
        { ...campaign, name: "Waiting, two areas", status: "submitted", market: "CBD, Westlands", submitted_at: new Date() },
        { ...campaign, name: "Waiting, old", status: "submitted", market: "Westlands", submitted_at: new Date("2020-01-01") },
        { ...campaign, name: "Elsewhere", status: "submitted", market: "Karen", submitted_at: new Date() },
      ],
    })
  }, 60_000)
  afterAll(async () => {
    await wipe()
    await prisma.$disconnect()
  })
  beforeEach(async () => {
    permissions = ["leads", "campaigns"]
    isAdmin = false
    await prisma.auditEvent.deleteMany({ where: { actor_user_id: "ops_export" } })
  })

  it("holds every matching row once, not one page", async () => {
    const res = await ask("leads", { search: TAG, status: "new" })
    expect(res.status).toBe(200)
    const text = new TextDecoder("utf-8", { ignoreBOM: true }).decode(await res.arrayBuffer())
    // The mark that tells Excel the file is UTF-8, so "Zoë" reads right.
    expect(text.startsWith("\uFEFFDate,Contact,Company,Email")).toBe(true)
    expect(text).toContain("Zoë")
    expect(text).toContain("'=HYPERLINK(1)")
    const emails = text.match(/lead\d+@export-test\.test/g) ?? []
    expect(emails).toHaveLength(120)
    expect(new Set(emails).size).toBe(120)
  })

  it("uses the campaign filters of the list, and leaves drafts out", async () => {
    const all = await (await ask("campaigns", { search: TAG })).text()
    expect(all).toContain("Elsewhere")
    expect(all).not.toContain("Draft one")
    const some = await (await ask("campaigns", { search: TAG, market: "Westlands", period: "7d", status: "submitted" })).text()
    expect(some).toContain("Waiting, two areas")
    expect(some).not.toMatch(/Waiting, old|Elsewhere|Draft one/)
  })

  it("matches the list route row for row", async () => {
    const { GET } = await import("@/app/v1/campaigns/route")
    const query = `search=${TAG}&market=Westlands`
    const list = (await (await GET(new Request(`http://localhost/v1/campaigns?${query}`))).json()) as { total: number; items: { name: string }[] }
    const file = await (await ask("campaigns", { search: TAG, market: "Westlands" })).text()
    expect(list.total).toBe(2)
    expect(file.trim().split("\n")).toHaveLength(list.total + 1)
    for (const item of list.items) expect(file).toContain(item.name)
  })

  it("needs the list's own permission", async () => {
    permissions = ["campaigns"]
    expect((await ask("leads")).status).toBe(403)
    expect((await ask("advertiser_orgs", { search: TAG })).status).toBe(200)
    permissions = ["drivers", "driver_applications"]
    expect((await ask("users", { type: "drivers" })).status).toBe(403)
  })

  it("refuses every list to someone without its permission", async () => {
    permissions = []
    const { OPS_LIST_KEYS } = await import("@workspace/ops-contracts")
    for (const list of OPS_LIST_KEYS) {
      const res = await ask(list, list === "users" ? { type: "drivers" } : {})
      expect([list, res.status]).toEqual([list, 403])
    }
    expect(await audits()).toHaveLength(0)
  })

  it("is limited per person, and more tightly for people from the sign-in service", async () => {
    isAdmin = true
    limit.mockResolvedValue(new Response(null, { status: 429 }))
    expect((await ask("leads")).status).toBe(429)
    expect((await ask("users", { type: "drivers" })).status).toBe(429)
    limit.mockResolvedValue(null)
    const calls = limit.mock.calls.slice(-2).map((c) => [c[1], c[2]])
    expect(calls[0]).toMatchObject(["ops-export", { identifier: "ops_export" }])
    expect(calls[1]).toMatchObject(["ops-export-users", { identifier: "ops_export" }])
  })

  it("refuses a filter the list doesn't know", async () => {
    expect((await ask("leads", { status: "nope" })).status).toBe(400)
    expect((await ask("leads", { market: "Westlands" })).status).toBe(400)
  })

  it("refuses more rows than the file may hold, and says what to do", async () => {
    await prisma.lead.createMany({
      data: Array.from({ length: 380 }, (_, i) => ({ contact_name: "More", email: `more${i}@${TAG}.test`, company_name: TAG, audience: "campaign" })),
    })
    const res = await ask("leads", { search: TAG }, "pdf")
    expect(res.status).toBe(413)
    expect(((await res.json()) as { error: string }).error).toContain("500")
    expect(await audits()).toHaveLength(0)
  })

  it("is recorded, without repeating what was searched for", async () => {
    await (await ask("leads", { search: TAG, status: "won" }, "xlsx")).arrayBuffer()
    const [event] = await audits()
    expect(event).toMatchObject({ action: "export", entity_type: "lead", org_id: null })
    expect(event!.summary).toContain("10 rows")
    expect(JSON.stringify(event)).not.toContain(TAG)
  }, 30_000)

  it("sends nothing when it can't be recorded", async () => {
    const write = vi.spyOn(prisma.auditEvent, "create").mockRejectedValueOnce(new Error("no database") as never)
    const res = await ask("leads", { search: TAG })
    write.mockRestore()
    expect(res.status).toBe(503)
    expect(await res.text()).not.toContain("Person")
  })

  it("makes real Excel and PDF files", async () => {
    const start = async (format: string) =>
      Buffer.from(await (await ask("leads", { search: TAG, status: "won" }, format)).arrayBuffer()).subarray(0, 4).toString()
    expect(await start("xlsx")).toMatch(/^PK/)
    expect(await start("pdf")).toBe("%PDF")
  }, 30_000)

  it("reads every page of people from the sign-in service, each once", async () => {
    isAdmin = true
    const user = (i: number) => ({ id: `u${i}`, fullName: `User ${i}`, createdAt: i })
    people.getUserList.mockImplementation(async ({ offset, limit }: { offset: number; limit: number }) => ({
      // One person repeats across the pages, as when somebody joins in between.
      data: Array.from({ length: 700 }, (_, i) => user(i)).slice(Math.max(0, offset - 1), offset + limit),
      totalCount: 700,
    }))
    const rows = (await (await ask("users", { type: "drivers", search: "user" })).text()).trim().split("\n")
    expect(rows).toHaveLength(701)
    // Drivers have no company, and their page shows no such column.
    expect(rows[0]).not.toContain("Company")
    expect(rows[1]).toContain("User 699")
    expect(people.getUserList.mock.calls[0]![0]).toMatchObject({ query: "user" })

    people.getUserList.mockClear().mockResolvedValue({ data: [], totalCount: 10_001 })
    expect((await ask("users", { type: "drivers" })).status).toBe(413)
    expect(people.getUserList).toHaveBeenCalledTimes(1)
  })

  it("says who is banned or suspended, as the list does", async () => {
    isAdmin = true
    const place = (who: string, kind: string, more: object = {}) => ({
      subject_type: "driver", subject_id: `${TAG}-${who}`, kind, reason: "Test", public_message: "Test", created_by_clerk_id: "ops_export", created_by_email: "ops-export@admobihq.com", ...more,
    })
    await prisma.accountRestriction.createMany({
      data: [place("held", "suspend"), place("held", "payout_hold"), place("lifted", "ban", { lifted_at: new Date() })],
    })
    const names = ["held", "lifted", "free"]
    people.getUserList.mockReset().mockResolvedValue({ data: names.map((n, i) => ({ id: `${TAG}-${n}`, fullName: `Person ${n}`, createdAt: i })), totalCount: 3 })
    const rows = (await (await ask("users", { type: "drivers" })).text()).trim().split(/\r?\n/)
    const status = (name: string) => rows.find((row) => row.includes(`Person ${name}`))?.split(",").at(-1)
    expect(names.map(status)).toEqual(["Suspended", "active", "active"])
  })

  it("names each campaign's contact and format, and still makes the PDF", async () => {
    const [head, row] = (await (await ask("campaigns", { search: "Elsewhere" })).text()).split(/\r?\n/)
    expect(head).toMatch(/,Contact,Format$/)
    expect(row).toMatch(new RegExp(`,c@${TAG}\\.test,[a-z ]+$`))
    const pdf = await ask("campaigns", { search: TAG }, "pdf")
    expect(Buffer.from(await pdf.arrayBuffer()).subarray(0, 4).toString()).toBe("%PDF")
  }, 30_000)

  it("reads people again when the number changes halfway, then gives up and says so", async () => {
    isAdmin = true
    const data = (offset: number, limit: number, total: number) =>
      Array.from({ length: total }, (_, i) => ({ id: `u${i}`, fullName: `User ${i}`, createdAt: i })).slice(offset, offset + limit)
    let calls = 0
    // Someone is deleted after the first page, so the second page starts one person late.
    people.getUserList.mockClear().mockImplementation(async ({ offset, limit }: { offset: number; limit: number }) => {
      const total = ++calls === 1 ? 701 : 700
      return { data: data(offset, limit, total), totalCount: total }
    })
    const res = await ask("users", { type: "drivers" })
    expect(res.status).toBe(200)
    expect((await res.text()).trim().split("\n")).toHaveLength(701)
    expect(people.getUserList).toHaveBeenCalledTimes(4)

    calls = 0
    people.getUserList.mockImplementation(async ({ offset, limit }: { offset: number; limit: number }) => {
      const total = 700 - ++calls
      return { data: data(offset, limit, total), totalCount: total }
    })
    await prisma.auditEvent.deleteMany({ where: { actor_user_id: "ops_export" } })
    const refused = await ask("users", { type: "drivers" })
    expect(refused.status).toBe(409)
    expect(((await refused.json()) as { error: string }).error).toMatch(/changed while/)
    expect(await audits()).toHaveLength(0)
  })

  it("can export every list", async () => {
    isAdmin = true
    people.getUserList.mockResolvedValue({ data: [], totalCount: 0 })
    const { OPS_LIST_KEYS } = await import("@workspace/ops-contracts")
    for (const list of OPS_LIST_KEYS) {
      const res = await ask(list, list === "users" ? { type: "drivers" } : { search: TAG })
      expect([list, res.status]).toEqual([list, 200])
    }
  }, 30_000)
})
