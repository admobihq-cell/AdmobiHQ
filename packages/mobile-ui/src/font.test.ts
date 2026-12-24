import { describe, expect, it } from "vitest"

import { faceOf, familyFor } from "./font"

describe("fonts", () => {
  it("maps a weight to its own family file", () => {
    expect(familyFor(faceOf({ fontWeight: "600" }, null)!)).toBe("InstrumentSans_600SemiBold")
    expect(familyFor(faceOf({ fontWeight: "bold" }, null)!)).toBe("InstrumentSans_700Bold")
    expect(familyFor(faceOf({}, null)!)).toBe("InstrumentSans_400Regular")
    expect(familyFor(faceOf({ fontWeight: 800 }, null)!)).toBe("InstrumentSans_700Bold")
    expect(familyFor(faceOf({ fontFamily: "display", fontWeight: "800" }, null)!)).toBe("SchibstedGrotesk_800ExtraBold")
  })

  it("inherits what nested text doesn't set", () => {
    const parent = faceOf({ fontFamily: "display", fontWeight: "800" }, null)
    expect(faceOf({}, parent)).toEqual({ display: true, weight: 800 })
    expect(faceOf({ fontWeight: "700" }, parent)).toEqual({ display: true, weight: 700 })
  })

  it("leaves icon fonts alone", () => {
    expect(faceOf({ fontFamily: "Feather" }, null)).toBeNull()
  })
})
