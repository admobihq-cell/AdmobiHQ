import { readdirSync, readFileSync } from "node:fs"
import path from "node:path"
import { expect, it } from "vitest"

import { corsHeaders } from "./cors"

it("browsers may call every method the routes answer", () => {
  const root = path.resolve(__dirname, "../app/v1")
  const used = new Set<string>()
  for (const file of readdirSync(root, { recursive: true, encoding: "utf8" })) {
    if (!/route\.tsx?$/.test(file)) continue
    const source = readFileSync(path.join(root, file), "utf8")
    for (const [, method] of source.matchAll(/export (?:async function|const) (GET|POST|PUT|PATCH|DELETE)\b/g)) used.add(method!)
  }
  const allowed = new Headers(corsHeaders("http://localhost:3001")).get("Access-Control-Allow-Methods")!.split(",")
  expect(used).toContain("PUT")
  expect([...used].filter((method) => !allowed.includes(method))).toEqual([])
})
