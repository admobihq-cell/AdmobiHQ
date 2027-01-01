import { afterEach, describe, expect, it, vi } from "vitest"

const file = vi.hoisted(() => ({ text: null as string | null }))
vi.mock("node:fs", () => ({ existsSync: () => file.text !== null, readFileSync: () => file.text }))

import { testDatabaseUrl } from "./test-database-url"

const LOCAL = "postgresql://postgres:x@127.0.0.1:5432/test"
const SHARED = "postgresql://user:secret@ep-shared.neon.tech/db"

describe("testDatabaseUrl", () => {
  afterEach(() => {
    vi.unstubAllEnvs()
    file.text = null
  })

  it.each([LOCAL, "postgresql://localhost/test", "postgresql://u@[::1]:5432/test"])("takes one on this computer: %s", (url) => {
    vi.stubEnv("DATABASE_URL", url)
    expect(testDatabaseUrl()).toBe(url)
  })

  it("takes a local one from .env.local, and has none when there is none, as in CI", () => {
    vi.stubEnv("DATABASE_URL", "")
    expect(testDatabaseUrl()).toBeUndefined()
    file.text = `A=1\nDATABASE_URL="${LOCAL}"\n`
    expect(testDatabaseUrl()).toBe(LOCAL)
  })

  it("refuses any other computer, given or from .env.local, and says what to set", () => {
    vi.stubEnv("DATABASE_URL", "")
    file.text = `DATABASE_URL=${SHARED}`
    expect(() => testDatabaseUrl()).toThrow(/ep-shared\.neon\.tech.*Set DATABASE_URL/s)
    for (const url of [SHARED, "postgresql://u@localhost.example.com/db", "not a url"]) {
      vi.stubEnv("DATABASE_URL", url)
      expect(() => testDatabaseUrl()).toThrow(/Set DATABASE_URL/)
      expect(() => testDatabaseUrl()).not.toThrow(/secret/)
    }
  })
})
