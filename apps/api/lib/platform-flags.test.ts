import { afterAll, beforeEach, describe, expect, it } from "vitest"

import { prisma } from "@/lib/prisma"
import { testDatabaseUrl } from "@/lib/test-database-url"

import { flagLaunchedAt, setPlatformFlag } from "./platform-flags"

const key = "holiday_greetings"
// It switches a real flag, so never on a shared database.
const local = /@(127\.0\.0\.1|localhost)[:/]/.test(testDatabaseUrl() ?? "")

describe.skipIf(!local)("platform flags", () => {
  const clear = () => prisma.platformFlag.deleteMany({ where: { key } })
  beforeEach(clear)
  afterAll(async () => {
    await clear()
    await prisma.$disconnect()
  })

  it("keeps the first launch date through off and on, and has none while off", async () => {
    expect(await flagLaunchedAt(key)).toBeNull()
    expect((await setPlatformFlag(key, false, "a@x.co")).first_enabled_at).toBeNull()
    const first = (await setPlatformFlag(key, true, "a@x.co")).first_enabled_at
    expect(first).toBeInstanceOf(Date)
    expect((await setPlatformFlag(key, false, "b@x.co")).first_enabled_at).toEqual(first)
    expect(await flagLaunchedAt(key)).toBeNull()
    expect((await setPlatformFlag(key, true, "b@x.co")).first_enabled_at).toEqual(first)
    expect(await flagLaunchedAt(key)).toEqual(first)
  })

  it("agrees on one date when two people switch it on together", async () => {
    await Promise.all([1, 2, 3].map(() => setPlatformFlag(key, true, "a@x.co")))
    const first = await flagLaunchedAt(key)
    expect((await setPlatformFlag(key, true, "a@x.co")).first_enabled_at).toEqual(first)
  })
})
