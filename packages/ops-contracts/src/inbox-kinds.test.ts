import { describe, expect, it } from "vitest"

import { INBOX_KINDS, inboxKind } from "./inbox-kinds"
import { NOTIFICATION_SENDS } from "./notification-types"

/** Written by the API outside the send ledger, so nothing else lists them. */
const ALWAYS_ON = {
  customer: [
    "campaign_submitted", "campaign_approved", "campaign_rejected", "campaign_changes_requested",
    "campaign_artwork_approved", "campaign_artwork_rejected", "campaign_artwork_loaded",
    "payment_received", "payment_not_applied", "payment_failed", "payment_review", "credit_released",
    "refund_sent", "refund_processed", "refund_delayed", "billing_document_sent", "billing_document_payment",
    "org_admin_request", "org_admin_request_approved", "org_admin_request_denied", "org_invitation_declined",
    "support_reply",
  ],
  driver: [
    "application_submitted", "application_approved", "application_rejected", "application_changes_requested",
    "payout_settled", "payout_failed", "payout_details_changed",
    "sos_acknowledged", "sos_resolved", "sos_message", "support_reply",
  ],
} as const

describe("inbox labels", () => {
  it.each(Object.keys(NOTIFICATION_SENDS))("has a label for the message %s", (kind) => {
    expect(kind in INBOX_KINDS.customer || kind in INBOX_KINDS.driver).toBe(true)
  })

  it.each(["customer", "driver"] as const)("labels every always-on message to a %s", (audience) => {
    for (const type of [...ALWAYS_ON[audience], "holiday_greeting", "account_warning"]) expect(INBOX_KINDS[audience], type).toHaveProperty(type)
  })

  it("names the topic, not always Campaign", () => {
    expect(inboxKind("customer", "payment_received").label).toBe("Payment")
    expect(inboxKind("customer", "role_changed").label).toBe("Team")
    expect(inboxKind("customer", "ownership_transferred").label).toBe("Team")
    expect(inboxKind("customer", "campaign_artwork_closed").label).toBe("Artwork")
    expect(inboxKind("driver", "payout_failed")).toMatchObject({ label: "Payout", tone: "warning" })
  })

  it("calls a message from a newer API an update, whatever its name", () => {
    for (const type of ["something_new", "toString", "constructor", "__proto__", ""]) {
      expect(inboxKind("customer", type)).toMatchObject({ label: "Update", tone: "neutral" })
      expect(inboxKind("driver", type)).toMatchObject({ label: "Update", tone: "neutral" })
    }
  })
})
