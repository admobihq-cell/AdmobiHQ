import { describe, expect, it, vi } from "vitest"

import type { ReportSettingsDto, ReportShareLinkCreatedDto, ReportShareLinkDto } from "./report-sharing"
import { createReportSharing, playsText, recipientChoices, saveRecipients, shareLinkRows, toggleRecipient } from "./report-sharing-ui"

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

  it("doesn't say a link works while the organization is suspended, and it can still be cancelled", () => {
    const rows = shareLinkRows([link(3), link(4, { revokedAt: "2027-01-05T09:00:00Z" })], NOW, { suspended: true })
    expect(rows.map((r) => [r.id, r.label, r.tone, r.active])).toEqual([[3, "Paused", "warning", true], [4, "Cancelled", "neutral", false]])
    expect(rows[0]!.detail).toBe("Opens again when the suspension is over. Ends on 2 Feb")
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

describe("an address on screen", () => {
  it.each([{ revokedAt: NOW.toISOString() }, { expiresAt: "2020-01-01T00:00:00Z" }])("goes away when a fresh list shows %j", async (change) => {
    const { server, store } = await opened()
    await store.make()
    await store.load()
    expect(store.get().made?.id).toBe(9)
    server.links = [link(9, change)]
    await store.load()
    expect(store.get().made).toBeNull()
  })

  it("isn't undone by a list that was asked for before the link was made", async () => {
    const { api, store } = await opened()
    let late!: (links: ReportShareLinkDto[]) => void
    api.list.mockImplementationOnce(() => new Promise((resolve) => (late = resolve)))
    const loading = store.load()
    await store.make()
    late([])
    await loading
    expect(store.get().links.map((l) => l.id)).toEqual([9])
  })

  it("isn't undone by a list that was asked for before a link was cancelled", async () => {
    const { api, store } = await opened([link(3)])
    let late!: (links: ReportShareLinkDto[]) => void
    api.list.mockImplementationOnce(() => new Promise((resolve) => (late = resolve)))
    const loading = store.load()
    await store.cancel(3)
    late([link(3)])
    await loading
    expect(store.get().links[0]!.revokedAt).not.toBeNull()
  })
})

describe("recipients", () => {
  const settings: ReportSettingsDto = {
    monthly: ["a", "gone"], campaign: ["a", "b"], configured: false, savedAt: null,
    members: [
      { clerkUserId: "a", name: "Amina", email: "amina@example.com", canSeeMoney: true },
      { clerkUserId: "b", name: null, email: null, canSeeMoney: false },
    ],
  }

  it("drops people who left, so an old list can still be saved", () => {
    expect(recipientChoices(settings)).toEqual({ monthly: ["a"], campaign: ["a", "b"], savedAt: null })
  })

  it("adds and removes one person from one list", () => {
    const choices = recipientChoices(settings)
    expect(toggleRecipient(choices, "monthly", "b")).toEqual({ monthly: ["a", "b"], campaign: ["a", "b"], savedAt: null })
    expect(toggleRecipient(choices, "campaign", "a")).toEqual({ monthly: ["a"], campaign: ["b"], savedAt: null })
  })

  describe("saveRecipients", () => {
    const choices = { monthly: ["b"], campaign: [] }
    const saved = { ...settings, ...choices, configured: true }
    const lost = async () => { throw new TypeError("Failed to fetch") }

    it("uses the answer when there is one", async () => {
      expect(await saveRecipients({ save: async () => saved, read: lost }, choices)).toEqual({ outcome: "saved", settings: saved })
    })

    it("is saved when only the answer was lost, whatever the order of the lists", async () => {
      const both = { monthly: ["b", "a"], campaign: [] }
      const fresh = { ...settings, monthly: ["a", "b"], campaign: [], configured: true }
      expect(await saveRecipients({ save: lost, read: async () => fresh }, both)).toEqual({ outcome: "saved", settings: fresh })
    })

    it("isn't saved when the lists are still the old ones, also when those were never chosen", async () => {
      expect(await saveRecipients({ save: lost, read: async () => settings }, choices)).toMatchObject({ outcome: "not_saved", settings, message: "That wasn't saved. Try again." })
      const defaults = { monthly: ["a"], campaign: ["a", "b"] }
      expect(await saveRecipients({ save: lost, read: async () => settings }, defaults)).toMatchObject({ outcome: "not_saved" })
    })

    it("doesn't know when the save is lost and reading fails too, and can check again", async () => {
      const unknown = await saveRecipients({ save: lost, read: lost }, choices)
      expect(unknown).toEqual({ outcome: "unknown", message: "We don't know if that was saved." })
      const save = vi.fn(lost)
      expect(await saveRecipients({ save, read: async () => saved }, choices, { onlyCheck: true })).toMatchObject({ outcome: "saved" })
      expect(save).not.toHaveBeenCalled()
    })

    it("says when somebody changed the lists first, and that the choice must be made again", async () => {
      const theirs = { ...settings, monthly: [], campaign: ["a"], configured: true, savedAt: "2027-01-10T08:00:00.000Z" }
      const save = async () => { throw refused(409, "These lists were changed.") }
      expect(await saveRecipients({ save, read: async () => theirs }, choices)).toEqual({ outcome: "not_saved", settings: theirs, message: "That wasn't saved. These lists were changed.", changed: true })
      // The change was this one: its answer was lost, and they pressed Save again.
      expect(await saveRecipients({ save, read: async () => saved }, choices)).toEqual({ outcome: "saved", settings: saved })
      // Nothing to show instead, so what they picked stays.
      expect(await saveRecipients({ save, read: lost }, choices)).not.toHaveProperty("changed")
    })

    it("passes on why it was refused, with the fresh team if there is one", async () => {
      const save = async () => { throw refused(400, "Everyone on the list must be on your team.") }
      const message = "That wasn't saved. Everyone on the list must be on your team."
      expect(await saveRecipients({ save, read: async () => settings }, choices)).toEqual({ outcome: "not_saved", settings, message })
      expect(await saveRecipients({ save, read: lost }, choices)).toEqual({ outcome: "not_saved", settings: undefined, message })
    })
  })
})
