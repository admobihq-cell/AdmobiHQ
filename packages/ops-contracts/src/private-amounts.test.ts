import { describe, expect, it } from "vitest"

import { hideAmounts, lastFour } from "./private-amounts"

describe("hideAmounts", () => {
  it.each([
    ["KES 1,200", "KES ••••"],
    ["KES 1,250.50 to pay", "KES •••• to pay"],
    ["-KES 5,000", "KES ••••"],
    ["− KES 5,000", "KES ••••"],
    ["KES -5,000", "KES ••••"],
    ["KES 1.2M", "KES ••••"],
    ["KES 50k–150k", "KES ••••"],
    ["$120 a month", "$•••• a month"],
    ["7 failed · KES 1,048,200", "7 failed · KES ••••"],
    ["KES 10 of KES 300 booked.", "KES •••• of KES •••• booked."],
  ])("%s", (text, hidden) => expect(hideAmounts(text)).toBe(hidden))

  it.each(["3 campaigns", "12,400 impressions", "Amount in KES", "—", "24 Jul 2026", "+12%"])("leaves %s alone", (text) =>
    expect(hideAmounts(text)).toBe(text),
  )
})

describe("lastFour", () => {
  it("keeps the last four", () => expect(lastFour("A012345678Z")).toBe("•••• 678Z"))
  it("shows nothing of a short one", () => expect(lastFour("1234")).toBe("••••"))
})
