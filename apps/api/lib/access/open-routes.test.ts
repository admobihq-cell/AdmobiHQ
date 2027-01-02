import { readdirSync, readFileSync } from "node:fs"
import { join } from "node:path"

import { expect, it } from "vitest"

/**
 * What a restricted person can still reach, read from the routes, method by method. The guards refuse them everywhere else, so
 * a new route or method is closed until someone adds it here on purpose, and nobody can close an SOS route by accident.
 */
const ROOT = join(__dirname, "../../app/v1")
const TOKEN = /export async function (GET|POST|PUT|PATCH|DELETE)\b|require(?:Customer|Driver)(?:Permission|Identity)?Access\(([^)]*)\)/g

type Guard = { endpoint: string; allow: "restricted" | "suspended_org" | null }

function guards(): Guard[] {
  return (readdirSync(ROOT, { recursive: true }) as string[])
    .map((file) => file.replaceAll("\\", "/"))
    .filter((file) => /^(customer|driver)\/.*route\.tsx?$/.test(file))
    .flatMap((file) => {
      let method = ""
      return [...readFileSync(join(ROOT, file), "utf8").matchAll(TOKEN)].flatMap((m): Guard[] => {
        if (m[1]) {
          method = m[1]
          return []
        }
        const allow = /allow: "(restricted|suspended_org)"/.exec(m[2]!)?.[1] as Guard["allow"] | undefined
        return [{ endpoint: `${method} ${file.replace(/\/route\.tsx?$/, "")}`, allow: allow ?? null }]
      })
    })
}

const listed = (allow: Guard["allow"]) => [...new Set(guards().filter((g) => g.allow === allow).map((g) => g.endpoint))].sort()

/** Anyone banned or suspended, too. The restriction isn't even looked up. */
const OPEN_TO_ALL: string[] = [
  "GET customer/account-status",
  "GET customer/announcements",
  "PATCH customer/announcements/[id]",
  "PATCH customer/announcements/read",
  "GET customer/mobile-announcements",
  "PATCH customer/mobile-announcements/[id]",
  "PATCH customer/mobile-announcements/read",
  "GET customer/finance/documents",
  "GET customer/finance/documents/[id]/pdf",
  "GET customer/finance/invoices",
  "GET customer/finance/invoices/[id]/pdf",
  "GET customer/finance/statements",
  "GET customer/finance/statements/[month]/pdf",
  "GET customer/finance/summary",
  "GET customer/finance/transactions",
  "GET customer/notification-preferences",
  "PATCH customer/notification-preferences",
  "GET customer/notifications",
  "PATCH customer/notifications/[id]",
  "PATCH customer/notifications/read",
  "GET customer/org",
  "POST customer/org/delete-organization",
  "GET customer/org/deletion-status",
  "POST customer/org/invitations/decline/[token]",
  "GET customer/payments/[reference]",
  "POST customer/payments/refund-request",
  "DELETE customer/privacy/account",
  "GET customer/privacy/export",
  "GET customer/privacy/exports",
  "GET customer/support-links",
  "GET driver/account-status",
  "GET driver/announcements",
  "PATCH driver/announcements/[id]",
  "PATCH driver/announcements/read",
  "GET driver/mobile-announcements",
  "PATCH driver/mobile-announcements/[id]",
  "PATCH driver/mobile-announcements/read",
  "GET driver/live",
  "GET driver/notification-preferences",
  "PATCH driver/notification-preferences",
  "GET driver/notifications",
  "PATCH driver/notifications/[id]",
  "PATCH driver/notifications/read",
  "GET driver/payouts",
  "DELETE driver/privacy/account",
  "GET driver/privacy/export",
  "GET driver/privacy/exports",
  "GET driver/profile",
  "GET driver/sos",
  "POST driver/sos",
  "GET driver/sos/[id]",
  "PATCH driver/sos/[id]",
  "POST driver/sos/[id]/location",
  "POST driver/sos/[id]/messages",
  "POST driver/sos/[id]/photos",
]

/** Members of a suspended organization, but nobody who is banned or suspended themselves. Reports go through reportRequest. */
const OPEN_TO_SUSPENDED_ORG: string[] = [
  "GET customer/campaigns",
  "GET customer/campaigns/[id]",
  "DELETE customer/campaigns/[id]/creative-changes/[changeId]",
  "GET customer/campaigns/[id]/creatives/[creativeId]/file",
  "GET customer/campaigns/[id]/proof-of-play",
  "POST customer/campaigns/[id]/withdraw",
  "GET customer/campaigns/statement",
  "POST customer/finance/documents/[id]/decision",
  "GET customer/live",
  "GET customer/media",
  "GET customer/media/[id]/file",
  "DELETE customer/media/[id]/star",
  "PUT customer/media/[id]/star",
  "GET customer/media/folders",
  "GET customer/org/activity",
  "GET customer/org/admin-requests",
  "DELETE customer/org/invitations/[invitationId]",
  "POST customer/org/leave",
  "GET customer/org/members",
  "DELETE customer/org/members/[id]",
  "GET customer/org/report-settings",
  "PUT customer/org/report-settings",
  "GET customer/org/roles",
  "GET customer/reports/campaigns/[id]/share-links",
  "DELETE customer/reports/campaigns/[id]/share-links/[linkId]",
  "GET customer/saved-views",
  "POST customer/saved-views",
  "DELETE customer/saved-views/[id]",
  "PATCH customer/saved-views/[id]",
  "GET customer/search",
  "GET customer/slots",
]

it("only these are open to everyone restricted", () => {
  expect(listed("restricted")).toEqual([...OPEN_TO_ALL].sort())
})

it("only these are open to a suspended organization", () => {
  expect(listed("suspended_org")).toEqual([...OPEN_TO_SUSPENDED_ORG].sort())
})

it("every guard of an SOS, export, deletion, receipt or refund route is open", () => {
  const always = / (driver\/(sos|privacy|payouts)|customer\/(privacy|finance\/(invoices|statements|summary|transactions)|payments\/(refund-request|\[reference\])))/
  expect(guards().filter((g) => always.test(g.endpoint) && g.allow !== "restricted")).toEqual([])
})
