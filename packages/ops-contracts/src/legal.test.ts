import { describe, expect, it } from "vitest"

import { LEGAL_DOCUMENTS, PRIVACY_POLICY, legalTextParts } from "./legal"
import { DATA_CATEGORIES, ODPC } from "./privacy"

describe("legal documents", () => {
  it("lists every kind of data we hold", () => {
    const groups = PRIVACY_POLICY.sections.flatMap((s) => s.blocks).find((b) => b.kind === "groups")
    expect(groups?.kind === "groups" && groups.items.length).toBe(DATA_CATEGORIES.length)
  })

  it("has unique headings, since they become link targets", () => {
    for (const doc of LEGAL_DOCUMENTS) {
      expect(new Set(doc.sections.map((s) => s.heading)).size).toBe(doc.sections.length)
    }
  })
})

describe("legalTextParts", () => {
  it("links addresses without swallowing the full stop, and the regulator", () => {
    expect(legalTextParts(`Email a.b@admobihq.com. Or the ${ODPC.name}.`)).toEqual([
      { text: "Email " },
      { text: "a.b@admobihq.com", href: "mailto:a.b@admobihq.com" },
      { text: ". Or the " },
      { text: ODPC.name, href: ODPC.website },
      { text: "." },
    ])
  })
})
