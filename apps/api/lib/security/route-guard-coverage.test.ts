import { readFileSync } from "node:fs"
import { globSync } from "node:fs"
import path from "node:path"
import { fileURLToPath } from "node:url"

import { describe, expect, it } from "vitest"

/**
 * Default-deny invariant (SECURITY.md §1): every `/v1/*` route handler that is
 * not explicitly public must enforce authentication/authorization as a guard
 * before it does any work. A route with no guard is, by Next.js's routing,
 * reachable by anyone — so a missing guard is a silent auth bypass, the single
 * highest-impact mistake someone can make adding a route here.
 *
 * This is a STATIC test: it reads the route source and checks that each
 * exported HTTP handler references an auth entry point. It is deliberately
 * coarse — it proves a guard is *present*, not that it is *correct* (ownership
 * scoping, 404-not-403 on mismatch, etc. are covered by each route's own
 * tests). Its job is to make "I forgot the guard entirely" impossible to merge.
 *
 * If you add a new auth wrapper, register it in VETTED_WRAPPERS. If you add a
 * route authenticated by something other than a Clerk guard (HMAC webhook,
 * cron secret, single-use token), add it to NON_CLERK_AUTH with a one-line
 * reason — don't weaken the guard list.
 */

const API_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..")
const APP_DIR = path.join(API_ROOT, "app")

// Guards from lib/api-utils.ts, lib/auth.ts, lib/*/*-auth.ts.
const GUARDS = [
  "requireOpsAccess", "requireOpsAdminAccess", "requireOpsPermissionAccess",
  "requireOpsUser", "requireOpsAdmin", "requireOpsPermission", "getOpsUser", "getOpsLiveAccess",
  "requireCustomerAccess", "requireCustomerUser", "requireCustomerPermissionAccess",
  "requireCustomerPermission", "requireCustomerIdentityAccess", "requireCustomerIdentity",
  "requireDriverAccess", "requireDriverUser",
]

// Helpers that call a guard internally and return/throw on failure. Verified by
// reading each one. A route delegating entirely to one of these is guarded.
const VETTED_WRAPPERS = ["reportRequest", "handleBulkRequest", "jobRoute"]

const AUTH_TOKENS = [...GUARDS, ...VETTED_WRAPPERS]
const METHODS = ["GET", "POST", "PUT", "PATCH", "DELETE"] as const

// Routes authenticated by something other than a Clerk guard. Each is verified
// in its own tests; listed here so the static check doesn't demand a guard.
const NON_CLERK_AUTH = new Set([
  // HMAC-SHA512 of the raw body (x-paystack-signature), verified before any work.
  "v1/payments/paystack/webhook/route.ts",
  // Approves only a payout we queued (exact amount, processing status); denies otherwise.
  "v1/payments/paystack/transfer-approval/route.ts",
  // The single-use, SHA-256-hashed invitation token IS the credential.
  "v1/customer/org/invitations/accept/[token]/route.ts",
  "v1/customer/org/invitations/decline/[token]/route.ts",
  // Vercel makes a function with a queue trigger (vercel.json) private: only Vercel Queues can call it
  // (vercel.com/docs/queues/concepts#consumer-function-security). @vercel/queue itself checks no signature, so
  // escalateIncident also refuses a stage before its time: a forged call can only do what the timer would.
  "api/queues/sos-escalation/route.ts",
])

/** Body of each exported handler, with the parameter list skipped. */
function handlerBodies(src: string): { method: string; body: string }[] {
  const out: { method: string; body: string }[] = []
  for (const m of METHODS) {
    const re = new RegExp(`export (?:async function|const) ${m}\\b`, "g")
    let match: RegExpExecArray | null
    while ((match = re.exec(src))) {
      const p = src.indexOf("(", match.index)
      if (p < 0) continue
      let pd = 0, k = p
      for (; k < src.length; k++) {
        if (src[k] === "(") pd++
        else if (src[k] === ")" && --pd === 0) { k++; break }
      }
      const i = src.indexOf("{", k)
      if (i < 0) continue
      let depth = 0, j = i
      for (; j < src.length; j++) {
        if (src[j] === "{") depth++
        else if (src[j] === "}" && --depth === 0) { j++; break }
      }
      out.push({ method: m, body: src.slice(i, j) })
    }
  }
  return out
}

/**
 * A thin handler often delegates: `export async function GET(req) { return handle(req) }`.
 * Inline every same-file helper the handler calls so the guard inside the
 * helper counts. One level is enough for the delegation patterns in this app.
 */
function resolveBody(handlerBody: string, src: string): string {
  let resolved = handlerBody
  for (const name of handlerBody.matchAll(/\b([a-z][A-Za-z0-9]*)\s*\(/g)) {
    const fn = name[1]
    const def = new RegExp(`(?:async function|function) ${fn}\\b`).exec(src)
    if (!def) continue
    const i = src.indexOf("{", def.index)
    if (i < 0) continue
    let depth = 0, j = i
    for (; j < src.length; j++) {
      if (src[j] === "{") depth++
      else if (src[j] === "}" && --depth === 0) { j++; break }
    }
    resolved += "\n" + src.slice(i, j)
  }
  return resolved
}

const routeFiles = globSync("**/route.ts", { cwd: APP_DIR })

describe("default-deny: every non-public /v1 handler enforces a guard", () => {
  it("scans the whole route tree (sanity: found a realistic number of routes)", () => {
    expect(routeFiles.length).toBeGreaterThan(100)
  })

  const unguarded: string[] = []
  for (const rel of routeFiles) {
    const posix = rel.replace(/\\/g, "/")
    if (posix.startsWith("v1/public/") || posix.startsWith("v1/health")) continue
    if (NON_CLERK_AUTH.has(posix)) continue

    const src = readFileSync(path.join(APP_DIR, rel), "utf8")
    const isCron = posix.startsWith("v1/cron/")

    for (const { method, body } of handlerBodies(src)) {
      const full = resolveBody(body, src)
      if (isCron) {
        if (!full.includes("CRON_SECRET") && !AUTH_TOKENS.some((t) => full.includes(t))) {
          unguarded.push(`${method} ${posix} (cron: no CRON_SECRET and no guard)`)
        }
        continue
      }
      if (!AUTH_TOKENS.some((t) => full.includes(t))) {
        unguarded.push(`${method} ${posix}`)
      }
    }
  }

  it("has no handler missing an auth guard", () => {
    expect(unguarded, `Unguarded handlers (add a require*Access guard, or register the route's auth in this test):\n${unguarded.join("\n")}`).toEqual([])
  })
})
