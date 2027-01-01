import { readdirSync, readFileSync } from "node:fs"
import { join } from "node:path"

import { expect, it } from "vitest"

/**
 * What a banned or suspended person can still reach, read from the routes. The guards refuse them everywhere else, so
 * a new route is closed until someone adds it here on purpose, and nobody can close an SOS route by accident.
 */
const ROOT = join(__dirname, "../../app/v1")
const GUARD = /require(?:Customer|Driver)(?:Permission|Identity)?Access\(([^)]*)\)/g

function guards(): { route: string; args: string }[] {
  return (readdirSync(ROOT, { recursive: true }) as string[])
    .map((file) => file.replaceAll("\\", "/"))
    .filter((file) => /^(customer|driver)\/.*route\.ts$/.test(file))
    .flatMap((file) => [...readFileSync(join(ROOT, file), "utf8").matchAll(GUARD)].map((m) => ({ route: file.replace("/route.ts", ""), args: m[1]! })))
}

const OPEN = [
  "customer/account-status",
  "customer/finance/documents",
  "customer/finance/documents/[id]/pdf",
  "customer/finance/invoices",
  "customer/finance/statements",
  "customer/finance/summary",
  "customer/finance/transactions",
  "customer/notification-preferences",
  "customer/notifications",
  "customer/notifications/[id]",
  "customer/notifications/read",
  "customer/org",
  "customer/org/delete-organization",
  "customer/org/deletion-status",
  "customer/org/invitations/decline/[token]",
  "customer/payments/[reference]",
  "customer/payments/refund-request",
  "customer/privacy/account",
  "customer/privacy/export",
  "customer/privacy/exports",
  "customer/support-links",
  "driver/account-status",
  "driver/live",
  "driver/notification-preferences",
  "driver/notifications",
  "driver/notifications/[id]",
  "driver/notifications/read",
  "driver/payouts",
  "driver/privacy/account",
  "driver/privacy/export",
  "driver/privacy/exports",
  "driver/profile",
  "driver/sos",
  "driver/sos/[id]",
  "driver/sos/[id]/location",
  "driver/sos/[id]/messages",
  "driver/sos/[id]/photos",
]

it("only these routes are open to a restricted person", () => {
  const open = new Set(guards().filter((g) => g.args.includes('allow: "restricted"')).map((g) => g.route))
  expect([...open].sort()).toEqual([...OPEN].sort())
})

it("every guard of an SOS, export, deletion, receipt or refund route is open", () => {
  const always = /^driver\/(sos|privacy|payouts)|^customer\/(privacy|finance\/(invoices|statements|summary|transactions)|payments\/(refund-request|\[reference\]))/
  const shut = guards().filter((g) => always.test(g.route) && !g.args.includes('allow: "restricted"'))
  expect(shut).toEqual([])
})
