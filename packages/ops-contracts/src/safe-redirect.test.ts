import { describe, expect, it } from "vitest"

import { localPath, safeRedirectPath } from "./safe-redirect"

describe("safeRedirectPath", () => {
  it("keeps same-origin paths", () => {
    expect(safeRedirectPath("/invitations/abc")).toBe("/invitations/abc")
    expect(safeRedirectPath("/campaigns?tab=draft")).toBe("/campaigns?tab=draft")
  })

  it("falls back to / for anything that could leave the origin", () => {
    for (const bad of [
      null,
      undefined,
      "",
      "https://evil.com",
      "//evil.com",
      "/\\evil.com",
      "/\t/evil.com",
      "/\n/evil.com",
      "javascript:alert(1)",
    ]) {
      expect(safeRedirectPath(bad)).toBe("/")
    }
  })
})

it("localPath gives a message's link only when it stays in the app", () => {
  for (const path of ["/", "/campaigns/12", "/feedback/abc?x=1"]) expect(localPath(path)).toBe(path)
  for (const bad of [null, undefined, 7, "", "campaigns", "https://evil.com", "//evil.com", "/\\evil.com", "/\t/evil.com", "javascript:alert(1)"]) {
    expect(localPath(bad)).toBeNull()
  }
})
