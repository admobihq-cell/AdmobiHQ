/*
 * Loaded into the API under test (NODE_OPTIONS=--require): emails and phone alerts are written to a file
 * instead of being sent, so a test never reaches a real person and can follow the links in its own mail.
 */
const fs = require("node:fs")

const file = process.env.E2E_OUTBOX
const real = globalThis.fetch
globalThis.fetch = async function (input, init) {
  const url = String(input?.url ?? input)
  if (!/^https:\/\/(api\.resend\.com|exp\.host)\//.test(url)) return real.call(this, input, init)
  if (file) fs.appendFileSync(file, `${JSON.stringify({ url, body: init?.body ? JSON.parse(String(init.body)) : null })}\n`)
  return new Response(JSON.stringify({ id: "captured", data: [] }), { status: 200, headers: { "Content-Type": "application/json" } })
}
