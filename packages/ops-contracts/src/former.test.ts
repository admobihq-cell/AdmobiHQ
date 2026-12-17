import { describe, expect, it } from "vitest"

import { formerName, orgDisplayName } from "./former"

describe("former labels", () => {
  it("marks a surviving name, or falls back to the bare label", () => {
    expect(formerName("Jane", "driver")).toBe("Jane (former driver)")
    expect(formerName("  ", "teamMember")).toBe("Former team member")
    expect(formerName(null, "staff")).toBe("Former staff")
  })

  it("labels orgs by state", () => {
    expect(orgDisplayName({ name: "Java House" })).toBe("Java House")
    expect(orgDisplayName({ name: "Java House", deleted_at: new Date() })).toBe("Java House (former advertiser)")
    expect(orgDisplayName(null)).toBe("Former advertiser")
  })
})
