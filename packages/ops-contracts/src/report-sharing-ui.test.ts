import { describe, expect, it, vi } from "vitest"

import type { ReportSettingsDto, ReportShareLinkCreatedDto, ReportShareLinkDto } from "./report-sharing"
import { createReportSharing, playsText, recipientChoices, shareLinkRows, toggleRecipient } from "./report-sharing-ui"

const NOW = new Date("2027-01-10T09:00:00Z")
const link = (id: number, over: Partial<ReportShareLinkDto> = {}): ReportShareLinkDto => ({
  id, createdByName: "Amina Otieno", createdAt: "2027-01-03T09:00:00Z", expiresAt: "2027-02-02T09:00:00Z", revokedAt: null, ...over,
})

describe("shareLinkRows", () => {
  it("lists working links first, and only those can be cancelled", () => {
    const rows = shareLinkRows(
      [link(4, { revokedAt: "2027-01-05T09:00:00Z" }), link(3), link(2, { expiresAt: "2027-01-10T08:59:00Z" }), link(1, { createdByName: null })],
      NOW,
    )
    expect(rows.map((r) => [r.id, r.label, r.active])).toEqual([[3, "Works", true], [1, "Works", true], [4, "Cancelled", false], [2, "Ended", false]])
    expect(rows[0]).toMatchObject({ title: "Made by Amina Otieno on 3 Jan", detail: "Works until 2 Feb" })
    expect(rows[1]!.title).toBe("Made on 3 Jan")
    expect(rows[2]!.detail).toBe("Cancelled on 5 Jan")
  })
})

it("gives missing play counts words, never 0 or a dash", () => {
  expect(playsText(null)).toBe("No count for this campaign")
  expect(playsText(0)).toBe("0")
  expect(playsText(12345)).toBe("12,345")
})

const refused = (status: number, message = "No") => Object.assign(new Error(message), { status })

async function opened(links: ReportShareLinkDto[] = []) {
  const server = { links }
  const created: ReportShareLinkCreatedDto = { ...link(9), url: "https://app.test/report/secret" }
  const api = {
    list: vi.fn(async () => server.links),
    make: vi.fn(async () => {
      server.links = [link(9), ...server.links]
      return created
    }),
    cancel: vi.fn(async (id: number) => {
      server.links = server.links.map((l) => (l.id === id ? { ...l, revokedAt: NOW.toISOString() } : l))
    }),
  }
  const store = createReportSharing(api)
  await store.load()
  return { api, server, store }
}

describe("createReportSharing", () => {
  it("makes one link for two fast presses, and keeps its address apart from the list", async () => {
    const { api, store } = await opened()
    const first = store.make()
    const second = store.make()
    expect(store.get().busy).toBe(true)
    await Promise.all([first, second])
    expect(api.make).toHaveBeenCalledTimes(1)
    expect(store.get()).toMatchObject({ busy: false, made: { id: 9, url: "https://app.test/report/secret" }, problem: null })
    expect(JSON.stringify(store.get().links)).not.toContain("secret")
  })

  it("makes nothing until the list is known", async () => {
    const api = { list: vi.fn(async () => { throw refused(500) }), make: vi.fn(), cancel: vi.fn() }
    const store = createReportSharing(api)
    await store.load()
    expect(store.get()).toMatchObject({ status: "error" })
    await store.make()
    expect(api.make).not.toHaveBeenCalled()
  })

  it("after a lost answer, finds the link that was made and says its address is gone", async () => {
    const { api, server, store } = await opened([link(3)])
    api.make.mockImplementationOnce(async () => {
      server.links = [link(9), ...server.links]
      throw new TypeError("Failed to fetch")
    })
    await store.make()
    expect(store.get().problem).toMatch(/can't show its address/)
    expect(store.get()).toMatchObject({ busy: false, made: null })
    expect(store.get().links).toHaveLength(2)
  })

  it("after a lost answer with no link made, they can try again", async () => {
    const { api, store } = await opened([link(3)])
    api.make.mockRejectedValueOnce(refused(503))
    await store.make()
    expect(store.get().problem).toMatch(/no link was made/)
    await store.make()
    expect(store.get().made?.id).toBe(9)
    expect(store.get().problem).toBeNull()
  })

  it("blocks a second link while it can't tell if the first was made", async () => {
    const { api, store } = await opened()
    api.make.mockRejectedValueOnce(new TypeError("offline"))
    api.list.mockRejectedValueOnce(new TypeError("offline"))
    await store.make()
    expect(store.get()).toMatchObject({ unsure: true, busy: false })
    await store.make()
    expect(api.make).toHaveBeenCalledTimes(1)
    await store.checkAgain()
    expect(store.get().unsure).toBe(false)
    expect(store.get().problem).toMatch(/no link was made/)
  })

  it("passes on a refusal in the API's words", async () => {
    const { api, store } = await opened()
    api.make.mockRejectedValueOnce(refused(409, "Only an approved campaign's report can be shared."))
    await store.make()
    expect(store.get().problem).toBe("Only an approved campaign's report can be shared.")
  })

  it("cancels once, and forgets the address of the cancelled link", async () => {
    const { api, store } = await opened()
    await store.make()
    const [done] = await Promise.all([store.cancel(9), store.cancel(9)])
    expect(done).toBe(true)
    expect(api.cancel).toHaveBeenCalledTimes(1)
    expect(store.get().made).toBeNull()
    expect(store.get().links![0]!.revokedAt).not.toBeNull()
  })

  it("keeps a cancel that went through although its answer was lost", async () => {
    const { api, server, store } = await opened([link(3)])
    api.cancel.mockImplementationOnce(async () => {
      server.links = [link(3, { revokedAt: NOW.toISOString() })]
      throw refused(500)
    })
    expect(await store.cancel(3)).toBe(true)
    expect(store.get().problem).toBeNull()
  })

  it("says the link still works when it wasn't cancelled", async () => {
    const { api, store } = await opened([link(3)])
    api.cancel.mockRejectedValueOnce(refused(500))
    expect(await store.cancel(3)).toBe(false)
    expect(store.get().problem).toBe("The link isn't cancelled, so it still works. Try again.")
    api.cancel.mockRejectedValueOnce(new TypeError("offline"))
    api.list.mockRejectedValueOnce(new TypeError("offline"))
    expect(await store.cancel(3)).toBe(false)
    expect(store.get().problem).toMatch(/don't know if the link is cancelled/)
  })
})

describe("recipients", () => {
  const settings: ReportSettingsDto = {
    monthly: ["a", "gone"], campaign: ["a", "b"], configured: false,
    members: [
      { clerkUserId: "a", name: "Amina", email: "amina@example.com", canSeeMoney: true },
      { clerkUserId: "b", name: null, email: null, canSeeMoney: false },
    ],
  }

  it("drops people who left, so an old list can still be saved", () => {
    expect(recipientChoices(settings)).toEqual({ monthly: ["a"], campaign: ["a", "b"] })
  })

  it("adds and removes one person from one list", () => {
    const choices = recipientChoices(settings)
    expect(toggleRecipient(choices, "monthly", "b")).toEqual({ monthly: ["a", "b"], campaign: ["a", "b"] })
    expect(toggleRecipient(choices, "campaign", "a")).toEqual({ monthly: ["a"], campaign: ["b"] })
  })
})
