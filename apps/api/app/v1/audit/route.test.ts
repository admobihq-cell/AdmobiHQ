import { readdirSync, readFileSync } from "node:fs"
import { join } from "node:path"

import { afterAll, beforeAll, describe, expect, it, vi } from "vitest"

import { AUDIT_ACTIONS, AUDIT_APPS, AUDIT_ENTITY_TYPES, SUPPORT_CHANNELS } from "@workspace/ops-contracts"

import { testDatabaseUrl } from "@/lib/test-database-url"

vi.mock("@/lib/api-utils", async () => ({
  ...(await vi.importActual<object>("@/lib/api-utils")),
  requireOpsPermissionAccess: vi.fn(async () => ({ access: { userId: "ops_audit", email: "a@admobihq.com" } })),
}))

it.each([
  ["kind of record", /entity_?[tT]ype:\s*"(\w+)"/g, AUDIT_ENTITY_TYPES, 20],
  // The next two skip types, like `action: "updateStatus"; ids: number[]`.
  ["action", /\baction:\s*"([\w.]+)"(?!\s*;)/g, AUDIT_ACTIONS, 5],
  ["app", /\bapp:\s*"([\w-]+)"(?!\s*\|)/g, AUDIT_APPS, 1],
] as const)("knows every %s the API writes to the log", (_, pattern, known, atLeast) => {
  const written = new Set<string>()
  for (const root of ["app", "lib"]) {
    for (const file of readdirSync(join(process.cwd(), root), { recursive: true, encoding: "utf8" })) {
      if (!/\.tsx?$/.test(file) || /\.test\./.test(file)) continue
      const source = readFileSync(join(process.cwd(), root, file), "utf8")
      for (const [, type] of source.matchAll(pattern)) written.add(type!)
    }
  }
  expect(written.size).toBeGreaterThan(atLeast)
  expect([...written].filter((value) => !known.includes(value as never))).toEqual([])
})

it("knows every channel of a support case, which is written as its app", () => {
  expect(SUPPORT_CHANNELS.filter((channel) => !AUDIT_APPS.includes(channel))).toEqual([])
})

describe.skipIf(!testDatabaseUrl())("GET /v1/audit", () => {
  let prisma: typeof import("@/lib/prisma").prisma
  const TAG = "audit-list-test"
  const wipe = () => prisma.auditEvent.deleteMany({ where: { actor_user_id: TAG } })
  const get = async (query: string) => (await import("./route")).GET(new Request(`http://localhost/v1/audit?${query}`))
  const items = async (query: string) => ((await (await get(query)).json()) as { items: { id: number; entity_type: string }[] }).items

  beforeAll(async () => {
    prisma = (await import("@/lib/prisma")).prisma
    await wipe()
    const row = { app: "api", actor_type: "ops_user", actor_user_id: TAG, action: "create", created_at: new Date("2026-06-01T09:00:00Z") }
    await prisma.auditEvent.createMany({
      data: Array.from({ length: 30 }, (_, i) => ({ ...row, entity_type: i < 3 ? "payout" : "lead", summary: `${TAG} ${i}` })),
    })
  })
  afterAll(async () => {
    await wipe()
    await prisma.$disconnect()
  })

  it("narrows to one kind of record", async () => {
    expect((await items(`search=${TAG}&entity_type=payout`)).map((r) => r.entity_type)).toEqual(["payout", "payout", "payout"])
  })

  it("refuses a filter value it doesn't know, rather than showing everything", async () => {
    for (const query of ["entity_type=nope", "action=nope", "app=nope", "entity_type=%20%20", "action=%20", "app=%20", "actor_email=%20"]) {
      const res = await get(`search=${TAG}&${query}`)
      expect([query, res.status]).toEqual([query, 400])
    }
  })

  it("repeats and skips nothing between pages, even for rows from one moment", async () => {
    for (const dir of ["asc", "desc"]) {
      const ids = (await Promise.all([1, 2, 3].map((page) => items(`search=${TAG}&pageSize=10&page=${page}&sortDir=${dir}`)))).flat().map((r) => r.id)
      expect(new Set(ids).size).toBe(30)
      expect(ids).toEqual([...ids].sort((a, b) => (dir === "asc" ? a - b : b - a)))
    }
  })
})
