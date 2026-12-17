// Creates load-test users in the DEV Clerk instances and mints long-lived tokens for k6.
// Usage: node seed-users.mjs <path to apps/api/.env.local> <drivers> <customers> <ops>
// Output: tokens.json next to this file. Idempotent: reuses users that already exist.
import fs from "node:fs"
import path from "node:path"
import { fileURLToPath } from "node:url"

const [envPath, nDrivers = "150", nCustomers = "100", nOps = "5"] = process.argv.slice(2)
const env = Object.fromEntries(
  fs.readFileSync(envPath, "utf8").split(/\r?\n/).filter((l) => /^[A-Z_a-z]+=/.test(l))
    .map((l) => { const i = l.indexOf("="); return [l.slice(0, i), l.slice(i + 1).replace(/^['"]|['"]$/g, "")] }),
)
const instances = {
  driver: { key: env.DRIVER_CLERK_SECRET_KEY, n: +nDrivers },
  customer: { key: env.CUSTOMER_CLERK_SECRET_KEY, n: +nCustomers },
  ops: { key: env.CLERK_SECRET_KEY, n: +nOps },
}
for (const [k, v] of Object.entries(instances)) {
  // Safety: never touch a production Clerk instance.
  if (!v.key?.startsWith("sk_test_")) throw new Error(`${k}: not a dev (sk_test_) key, refusing`)
}

const TEMPLATE = "loadtest"
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

async function clerk(key, method, p, body) {
  for (let attempt = 0; ; attempt++) {
    const res = await fetch(`https://api.clerk.com/v1${p}`, {
      method,
      headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
      body: body ? JSON.stringify(body) : undefined,
    })
    if (res.status === 429 && attempt < 8) { await sleep(2000 * (attempt + 1)); continue }
    const json = await res.json().catch(() => ({}))
    return { status: res.status, json }
  }
}

async function ensureTemplate(key) {
  const list = await clerk(key, "GET", "/jwt_templates")
  if (Array.isArray(list.json) && list.json.some((t) => t.name === TEMPLATE)) return
  const r = await clerk(key, "POST", "/jwt_templates", { name: TEMPLATE, claims: {}, lifetime: 6 * 3600, allowed_clock_skew: 30 })
  if (r.status >= 300) throw new Error(`template: ${r.status} ${JSON.stringify(r.json)}`)
}

async function ensureUser(key, email) {
  const created = await clerk(key, "POST", "/users", {
    email_address: [email], username: email.split("+")[0].replace(/[^a-z0-9_-]/g, "_"), password: "Loadtest-Only-2026!", skip_password_checks: true,
    first_name: "Load", last_name: "Test",
  })
  if (created.status < 300) return created.json.id
  const found = await clerk(key, "GET", `/users?email_address=${encodeURIComponent(email)}`)
  if (Array.isArray(found.json) && found.json[0]) return found.json[0].id
  throw new Error(`user ${email}: ${created.status} ${JSON.stringify(created.json)}`)
}

async function mintToken(key, userId) {
  const s = await clerk(key, "POST", "/sessions", { user_id: userId })
  if (s.status >= 300) throw new Error(`session: ${s.status} ${JSON.stringify(s.json)}`)
  const t = await clerk(key, "POST", `/sessions/${s.json.id}/tokens/${TEMPLATE}`)
  if (t.status >= 300) throw new Error(`token: ${t.status} ${JSON.stringify(t.json)}`)
  return t.json.jwt
}

const out = {}
for (const [kind, { key, n }] of Object.entries(instances)) {
  await ensureTemplate(key)
  out[kind] = []
  for (let i = 1; i <= n; i++) {
    const email = `loadtest-${kind}${kind === "ops" ? "x" : ""}-${String(i).padStart(4, "0")}+clerk_test@${kind === "ops" ? "admobihq.com" : "example.com"}`
    let userId
    try { userId = await ensureUser(key, email) } catch (e) {
      if (String(e.message).includes("user_quota_exceeded")) { console.log(`${kind}: dev instance user cap hit at ${i - 1}`); break }
      throw e
    }
    if (kind === "ops") {
      // ops access = membership in CLERK_ORG_ID; 409/422 means already a member.
      const m = await clerk(key, "POST", `/organizations/${env.CLERK_ORG_ID}/memberships`, { user_id: userId, role: "org:admin" })
      if (m.json?.errors?.[0]?.code === "organization_membership_quota_exceeded") { console.log(`ops: org member cap hit at ${i - 1}`); break }
    }
    out[kind].push({ userId, token: await mintToken(key, userId) })
    if (i % 25 === 0) console.log(`${kind}: ${i}/${n}`)
  }
}
const file = path.join(path.dirname(fileURLToPath(import.meta.url)), "tokens.json")
fs.writeFileSync(file, JSON.stringify(out))
console.log("wrote", file, Object.fromEntries(Object.entries(out).map(([k, v]) => [k, v.length])))
