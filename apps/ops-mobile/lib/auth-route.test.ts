import { describe, expect, it } from "vitest"

import { authRedirect } from "./auth-route"

const SIGNED_OUT = { signedIn: false, staff: false }
const STAFF = { signedIn: true, staff: true }
const NOT_STAFF = { signedIn: true, staff: false }

describe("authRedirect", () => {
  it("lets everyone read the legal documents", () => {
    for (const who of [SIGNED_OUT, STAFF, NOT_STAFF]) expect(authRedirect({ ...who, section: "legal" })).toBeNull()
  })

  it("keeps signed-out people on the sign-in screens", () => {
    expect(authRedirect({ ...SIGNED_OUT, section: "sign-in" })).toBeNull()
    expect(authRedirect({ ...SIGNED_OUT, section: "sign-up" })).toBeNull()
    for (const section of [undefined, "(ops)", "(customer)", "onboarding-replay"]) {
      expect(authRedirect({ ...SIGNED_OUT, section })).toBe("/sign-in")
    }
  })

  it("keeps staff in ops", () => {
    expect(authRedirect({ ...STAFF, section: "(ops)" })).toBeNull()
    expect(authRedirect({ ...STAFF, section: "onboarding-replay" })).toBeNull()
    for (const section of [undefined, "sign-in", "(customer)"]) expect(authRedirect({ ...STAFF, section })).toBe("/(ops)/dashboard")
  })

  it("never shows ops to anyone else", () => {
    expect(authRedirect({ ...NOT_STAFF, section: "(customer)" })).toBeNull()
    for (const section of [undefined, "sign-in", "(ops)", "onboarding-replay"]) {
      expect(authRedirect({ ...NOT_STAFF, section })).toBe("/(customer)")
    }
  })
})
