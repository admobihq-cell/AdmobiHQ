import { opsScreenRule } from "@workspace/ops-contracts"
import { expect, it } from "vitest"

import { TOUR_CHAPTERS } from "./tour-chapters"

/** Open to everyone in the app, so they have no rule. */
const OPEN = ["dashboard", "profile"]

// A name with no rule counts as allowed, so a typo would show a chapter to people who can't open it.
it("names a real rule for everything a step or chapter needs", () => {
  const needs = TOUR_CHAPTERS.flatMap((c) => [c.needs, ...c.steps.map((s) => s.needs)]).filter((n) => n !== undefined)
  expect(needs.filter((n) => !OPEN.includes(n) && !opsScreenRule(n))).toEqual([])
})
