import { describe, expect, it } from "vitest"

import { cardEnd, chaptersFor, searchChapters, type TourChapter } from "./tour-model"

const chapters: TourChapter[] = [
  { key: "welcome", title: "Welcome", summary: "", steps: [{ title: "Hello", description: "" }] },
  {
    key: "money",
    title: "Your wallet",
    summary: "",
    needs: "billing:read",
    steps: [
      { title: "Balance", description: "" },
      { title: "Top up", description: "Pay by M-Pesa", needs: "billing:write" },
    ],
  },
  { key: "invite", title: "Invite", summary: "", steps: [{ title: "Invite", description: "", needs: "team:manage" }] },
]

describe("tour", () => {
  it("leaves out what someone has no permission for", () => {
    const seen = (...held: string[]) => chaptersFor(chapters, (p) => held.includes(p)).map((c) => [c.key, c.steps.length])
    expect(seen()).toEqual([["welcome", 1]])
    expect(seen("billing:read")).toEqual([["welcome", 1], ["money", 1]])
    expect(seen("billing:write")).toEqual([["welcome", 1]])
    expect(seen("billing:read", "billing:write", "team:manage")).toEqual([["welcome", 1], ["money", 2], ["invite", 1]])
  })

  it("finds a chapter by the words in its steps", () => {
    expect(searchChapters(chapters, "m-pesa pay").map((c) => c.key)).toEqual(["money"])
    expect(searchChapters(chapters, " ")).toHaveLength(3)
    expect(searchChapters(chapters, "parcel")).toEqual([])
  })

  it("keeps the card off its target", () => {
    const screen = { height: 800, top: 40, bottom: 20 }
    const at = (y: number, height: number) => cardEnd({ x: 0, y, width: 300, height }, screen, 240)
    expect(at(100, 200)).toBe("bottom")
    expect(at(600, 100)).toBe("top")
    expect(at(100, 600)).toBe(null)
    expect(at(1200, 50)).toBe(null)
  })
})
