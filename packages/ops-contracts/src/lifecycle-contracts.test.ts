import { expect, it } from "vitest"

import { accountNoteCreateSchema, isRestrictionActive, restrictionCreateSchema, restrictionPermission, suspensionEndsAt } from "./account-controls"
import { nairobiDay } from "./analytics"
import { customerDocumentActions, documentDecisionSchema } from "./billing-answers"
import { campaignCopyModes, campaignCopySchema } from "./campaign-copies"
import { campaignFeedbackSchema } from "./campaign-feedback"
import { creativeChangeCreateSchema, creativeChangeReviewSchema } from "./creative-changes"
import { notificationPreferenceSchema, preferenceForSend, toNotificationPreferences, wantsNotification } from "./notification-types"
import { LIST_EXPORT_COLUMNS, listExportSchema, readListFilters } from "./ops-lists"
import { reportSettingsSchema } from "./report-sharing"
import { customerSavedViewCreateSchema, opsSavedViewCreateSchema, savedViewUpdateSchema } from "./saved-views"
import { safetyIncidentLogSchema } from "./sos-log"

const UUID = "7b0f4a3e-2f0c-4a57-9c5e-0d6a5f0f1a11"

it("sends optional messages by default, except the weekly summary", () => {
  expect(wantsNotification("campaign_updates", "email", undefined)).toBe(true)
  expect(wantsNotification("campaign_updates", "email", false)).toBe(false)
  expect(wantsNotification("weekly_summary", "email", undefined)).toBe(false)
  expect(wantsNotification("weekly_summary", "email", true)).toBe(true)
  // Never sent to phones, whatever is saved.
  expect(wantsNotification("monthly_report", "push", true)).toBe(false)
})

it("applies a choice to the message kinds it covers", () => {
  for (const kind of ["campaign_live", "campaign_ending", "campaign_wrap_up", "reengagement", "holiday_greeting"]) {
    expect(wantsNotification(kind, "email", false), kind).toBe(false)
    expect(wantsNotification(kind, "email", undefined), kind).toBe(true)
  }
  expect(wantsNotification("campaign_wrap_up", "push", false)).toBe(false)
  // Win-back is never sent to phones.
  expect(wantsNotification("reengagement", "push", true)).toBe(false)
  expect(wantsNotification("driver_payout", "email", false)).toBe(true)
})

it("never lets anyone turn off an always-on message", () => {
  expect(wantsNotification("payment_received", "email", false)).toBe(true)
  expect(notificationPreferenceSchema("customer").safeParse({ type: "payment_received", channel: "email", enabled: false }).success).toBe(false)
  expect(preferenceForSend("driver_payout", "email")).toBeNull()
})

it("offers drivers only what drivers get", () => {
  expect(toNotificationPreferences("driver", [{ type: "product_news", channel: "push", enabled: false }])).toEqual([
    { type: "product_news", push: false, email: true },
    { type: "holiday_greetings", push: true, email: true },
  ])
  expect(toNotificationPreferences("customer", [])).toHaveLength(8)
  const driver = notificationPreferenceSchema("driver")
  expect(driver.safeParse({ type: "win_back", channel: "email", enabled: false }).success).toBe(false)
  expect(driver.safeParse({ type: "product_news", channel: "in_app", enabled: false }).success).toBe(false)
  expect(driver.safeParse({ type: "product_news", channel: "push", enabled: false }).success).toBe(true)
})

it("lets the wrap-up email follow the campaign reports choice, and its phone alert campaign updates", () => {
  expect(preferenceForSend("campaign_wrap_up", "email")).toBe("campaign_reports")
  expect(preferenceForSend("campaign_wrap_up", "push")).toBe("campaign_updates")
})

it("extends only a campaign that is approved and not over", () => {
  const campaign = { status: "approved", starts_on: "2027-01-01", ends_on: "2027-01-10" }
  expect(campaignCopyModes(campaign, "2027-01-10")).toEqual(["duplicate", "extend", "add_budget"])
  expect(campaignCopyModes(campaign, "2027-01-11")).toEqual(["duplicate"])
  expect(campaignCopyModes({ ...campaign, status: "submitted" }, "2027-01-05")).toEqual(["duplicate"])
  expect(campaignCopySchema.safeParse({ mode: "duplicate", status: "approved" }).success).toBe(false)
})

it("takes one source for new artwork, and a reason to reject it", () => {
  const upload = { uploadId: UUID, resourceType: "image" }
  expect(creativeChangeCreateSchema.safeParse({ creativeId: 1, mediaAssetId: 2 }).success).toBe(true)
  expect(creativeChangeCreateSchema.safeParse({ creativeId: 1, ...upload }).success).toBe(true)
  expect(creativeChangeCreateSchema.safeParse({ creativeId: 1 }).success).toBe(false)
  expect(creativeChangeCreateSchema.safeParse({ creativeId: 1, mediaAssetId: 2, ...upload }).success).toBe(false)
  expect(creativeChangeReviewSchema.safeParse({ action: "reject" }).success).toBe(false)
  expect(creativeChangeReviewSchema.safeParse({ action: "loaded" }).success).toBe(true)
})

it("offers payment from KES 3 and an answer until the quote expires", () => {
  const invoice = { kind: "invoice", status: "sent", totalKes: 3, balanceKes: 3, dueDate: "2027-01-01", converted: false } as const
  expect(customerDocumentActions(invoice, "2027-02-01")).toEqual({ pay: true, payKes: 3, answer: false })
  expect(customerDocumentActions({ ...invoice, balanceKes: 2.99 }, "2027-01-01").pay).toBe(false)
  expect(customerDocumentActions({ ...invoice, status: "void" }, "2027-01-01").pay).toBe(false)
  const quote = { ...invoice, kind: "quote" } as const
  expect(customerDocumentActions(quote, "2027-01-01")).toEqual({ pay: false, payKes: 3, answer: true })
  expect(customerDocumentActions({ ...quote, converted: true }, "2027-01-01").answer).toBe(false)
  expect(customerDocumentActions(quote, "2027-01-02").answer).toBe(false)
  expect(documentDecisionSchema.safeParse({ decision: "accepted", amountKes: 1 }).success).toBe(false)
})

it("keeps scores from 1 to 5 and comments short", () => {
  for (const score of [0, 6, 2.5]) expect(campaignFeedbackSchema.safeParse({ score }).success).toBe(false)
  expect(campaignFeedbackSchema.safeParse({ score: 5, comment: "x".repeat(1001) }).success).toBe(false)
  expect(campaignFeedbackSchema.safeParse({ score: 1 }).success).toBe(true)
})

it("takes an empty recipient list, and each person once", () => {
  expect(reportSettingsSchema.safeParse({ monthly: [], campaign: ["user_1"] }).success).toBe(true)
  expect(reportSettingsSchema.safeParse({ monthly: ["user_1", "user_1"], campaign: [] }).success).toBe(false)
})

it("names the filters it had to drop", () => {
  expect(readListFilters("campaigns", { market: "Westlands", status: "waiting", page: "2", toString: "x" })).toEqual({
    filters: { market: "Westlands" },
    dropped: ["status", "page", "toString"],
  })
})

it("refuses an export or a saved view with a filter the list doesn't have", () => {
  expect(listExportSchema.safeParse({ list: "campaigns", filters: { status: "submitted" }, format: "csv" }).success).toBe(true)
  expect(listExportSchema.safeParse({ list: "campaigns", filters: { status: "nope" }, format: "csv" }).success).toBe(false)
  expect(listExportSchema.safeParse({ list: "users", format: "csv" }).success).toBe(false)
  const view = { page: "campaigns", name: "Westlands to review", query: { market: "Westlands", period: "this_month" } }
  expect(opsSavedViewCreateSchema.parse(view).isDefault).toBe(false)
  expect(opsSavedViewCreateSchema.safeParse({ ...view, query: { page: "2" } }).success).toBe(false)
  expect(customerSavedViewCreateSchema.safeParse({ page: "reports", name: "CBD", query: { market: "CBD", range: "30d" } }).success).toBe(true)
  expect(savedViewUpdateSchema.safeParse({}).success).toBe(false)
  expect(savedViewUpdateSchema.parse({ name: "New" })).toEqual({ name: "New" })
})

it("never lets a saved view be the default on the SOS list", () => {
  const view = { page: "safety", name: "Mine", query: { status: "new" } }
  expect(opsSavedViewCreateSchema.safeParse(view).success).toBe(true)
  expect(opsSavedViewCreateSchema.safeParse({ ...view, isDefault: true }).success).toBe(false)
  expect(opsSavedViewCreateSchema.safeParse({ ...view, page: "campaigns", query: {}, isDefault: true }).success).toBe(true)
})

it("exports what the SOS, campaign and people lists show", () => {
  const cell = (list: "safety" | "campaigns" | "users", header: string, row: object) =>
    (LIST_EXPORT_COLUMNS[list] as readonly { header: string; value: (r: never) => unknown }[]).find((c) => c.header === header)?.value(row as never)
  expect(cell("safety", "Place given", { reported_place: "Thika Road" })).toBe("Thika Road")
  expect(cell("safety", "Logged by", { logged_by_name: "Amina" })).toBe("Amina")
  expect(cell("safety", "Escalated", { escalated_at: "2026-12-01T10:00:00Z", admins_alerted_at: null })).toContain("All staff alerted again")
  expect(cell("campaigns", "Artwork change", { artwork_change: "pending" })).toBe("New artwork to review")
  expect(cell("campaigns", "Artwork change", { artwork_change: null })).toBeNull()
  expect(cell("campaigns", "Contact", { contact_email: "a@b.co" })).toBe("a@b.co")
  expect(cell("campaigns", "Format", { format: "taxi_top" })).toBe("taxi top")
  // Signed-in status alone would call somebody we suspended "active".
  expect(cell("users", "Status", { status: "active", restriction: "suspend" })).toBe("Suspended")
  expect(cell("users", "Status", { status: "active", restriction: null })).toBe("active")
})

it("keeps private details out of export files", () => {
  const keys = Object.values(LIST_EXPORT_COLUMNS).flatMap((columns) => columns.map((c) => c.key))
  expect(keys.filter((key) => /national|kra_pin|payout|note/.test(key))).toEqual([])
})

it("allows only the restrictions that fit, with an end for a person's suspension", () => {
  const words = { reason: "Fake artwork", publicMessage: "Please contact us.", confirm: "Jane" }
  const ok = (subject: Parameters<typeof restrictionCreateSchema>[0], body: object) => restrictionCreateSchema(subject).safeParse(body).success
  expect(ok("customer", { kind: "ban", ...words })).toBe(true)
  expect(ok("org", { kind: "ban", ...words })).toBe(false)
  expect(ok("customer", { kind: "ban", ...words, confirm: undefined })).toBe(false)
  expect(ok("driver", { kind: "suspend", ...words })).toBe(false)
  expect(ok("driver", { kind: "suspend", ...words, endsOn: "2999-01-01" })).toBe(true)
  // Already over: it would block nobody.
  expect(ok("driver", { kind: "suspend", ...words, endsOn: "2026-12-31" })).toBe(false)
  expect(ok("org", { kind: "suspend", ...words, endsOn: nairobiDay(new Date()) })).toBe(false)
  expect(ok("org", { kind: "suspend", ...words })).toBe(true)
  expect(ok("driver", { kind: "payout_hold", reason: "Checking details" })).toBe(true)
  expect(ok("customer", { kind: "payout_hold", reason: "Checking details" })).toBe(false)
  expect([restrictionPermission("payout_hold"), restrictionPermission("ban")]).toEqual(["payouts", "admin"])
  expect(accountNoteCreateSchema.safeParse({ kind: "warning", body: "x".repeat(2001) }).success).toBe(false)
})

it("ends a suspension at midnight in Nairobi, by itself", () => {
  const ends_at = suspensionEndsAt("2027-02-01")
  expect(ends_at.toISOString()).toBe("2027-01-31T21:00:00.000Z")
  expect(isRestrictionActive({ lifted_at: null, ends_at }, new Date("2027-01-31T20:59:59Z"))).toBe(true)
  expect(isRestrictionActive({ lifted_at: null, ends_at }, ends_at)).toBe(false)
  expect(isRestrictionActive({ lifted_at: null, ends_at: null })).toBe(true)
  expect(isRestrictionActive({ lifted_at: new Date(), ends_at: null })).toBe(false)
})

it("needs someone to help before logging an SOS", () => {
  const base = { client_request_id: UUID, type: "accident" }
  expect(safetyIncidentLogSchema.safeParse(base).success).toBe(false)
  expect(safetyIncidentLogSchema.safeParse({ ...base, driver_phone: "0712 345 678" }).success).toBe(true)
  expect(safetyIncidentLogSchema.safeParse({ ...base, driver_profile_id: 4 }).success).toBe(true)
  expect(safetyIncidentLogSchema.safeParse({ ...base, driver_name: "Ali", client_request_id: "1" }).success).toBe(false)
  expect(safetyIncidentLogSchema.safeParse({ ...base, driver_name: "Ali", reported_place: "x".repeat(301) }).success).toBe(false)
})
