import { describe, expect, it } from "vitest"

import { CUSTOMER_EXPORT_SECTIONS, parseExportSections } from "./privacy"

describe("parseExportSections", () => {
  it("keeps only allowlisted names, in canonical order", () => {
    expect(parseExportSections("billing,account,../../etc,ACCOUNT", CUSTOMER_EXPORT_SECTIONS)).toEqual(["account", "billing"])
  })

  it("treats a missing or all-unknown list as everything", () => {
    expect(parseExportSections(null, CUSTOMER_EXPORT_SECTIONS)).toEqual([...CUSTOMER_EXPORT_SECTIONS])
    expect(parseExportSections("nope", CUSTOMER_EXPORT_SECTIONS)).toEqual([...CUSTOMER_EXPORT_SECTIONS])
  })
})
