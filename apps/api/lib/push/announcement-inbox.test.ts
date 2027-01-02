import { beforeEach, describe, expect, it, vi } from "vitest"

const { findMany, findFirst } = vi.hoisted(() => ({ findMany: vi.fn(), findFirst: vi.fn() }))
vi.mock("@/lib/prisma", () => ({ prisma: { announcementDelivery: { findMany, findFirst } } }))

import { listAnnouncementDeliveries } from "./announcement-inbox"

const where = () => findMany.mock.calls[0]![0].where

beforeEach(() => {
  findMany.mockReset().mockResolvedValue([])
  findFirst.mockReset()
})

describe("listAnnouncementDeliveries cursor", () => {
  it("continues after the cursor row, with ties broken by id", async () => {
    const at = new Date("2026-12-01T10:00:00Z")
    findFirst.mockResolvedValue({ created_at: at })
    await listAnnouncementDeliveries("driver-mobile", "user_1", "42")
    expect(findFirst.mock.calls[0]![0].where).toEqual({ id: 42, clerk_user_id: "user_1", app: "driver-mobile" })
    expect(where().OR).toEqual([{ created_at: { lt: at } }, { created_at: at, id: { lt: 42 } }])
    expect(findMany.mock.calls[0]![0].orderBy).toEqual([{ created_at: "desc" }, { id: "desc" }])
  })

  it.each([undefined, null, "", "abc", "-1", "1.5", "99999999999"])("ignores %s", async (cursor) => {
    await listAnnouncementDeliveries("driver-mobile", "user_1", cursor)
    expect(findFirst).not.toHaveBeenCalled()
    expect(where().OR).toBeUndefined()
  })

  it("ignores a cursor that isn't the caller's row", async () => {
    findFirst.mockResolvedValue(null)
    await listAnnouncementDeliveries("driver-mobile", "user_1", "7")
    expect(where().OR).toBeUndefined()
  })
})
