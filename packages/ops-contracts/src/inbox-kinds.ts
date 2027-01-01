import type { NotificationAudience } from "./notification-types"

/** What an inbox row says it's about. `icon` is a Feather name, for the phone apps. */
export type InboxKind = {
  label: string
  tone: "neutral" | "info" | "success" | "warning"
  icon: "activity" | "alert-triangle" | "bar-chart-2" | "credit-card" | "file-text" | "gift" | "image" | "info" | "message-circle" | "shield" | "star" | "users" | "volume-2"
}

const kind = (label: string, icon: InboxKind["icon"]) => (tone: InboxKind["tone"]): InboxKind => ({ label, icon, tone })
const campaign = kind("Campaign", "activity")
const artwork = kind("Artwork", "image")
const report = kind("Report", "bar-chart-2")
const payment = kind("Payment", "credit-card")
const refund = kind("Refund", "credit-card")
const billing = kind("Billing", "file-text")
const team = kind("Team", "users")
const support = kind("Support", "message-circle")
const account = kind("Account", "shield")
const application = kind("Application", "shield")
const payout = kind("Payout", "credit-card")
const safety = kind("Safety", "alert-triangle")
const greeting = kind("Greeting", "gift")
const news = kind("News", "volume-2")
const UPDATE = kind("Update", "info")("neutral")

/** By the `type` of an inbox row. A new kind of message needs a line here: a test fails without one. */
export const INBOX_KINDS: Record<NotificationAudience, Record<string, InboxKind>> = {
  customer: {
    campaign_submitted: campaign("info"),
    campaign_approved: campaign("success"),
    campaign_rejected: campaign("warning"),
    campaign_changes_requested: campaign("warning"),
    campaign_live: campaign("success"),
    campaign_ending: campaign("info"),
    campaign_wrap_up: campaign("info"),
    campaign_feedback: kind("Feedback", "star")("info"),
    campaign_artwork_approved: artwork("success"),
    campaign_artwork_rejected: artwork("warning"),
    campaign_artwork_loaded: artwork("success"),
    campaign_artwork_closed: artwork("warning"),
    weekly_summary: report("info"),
    monthly_report: report("info"),
    reengagement: news("neutral"),
    payment_received: payment("success"),
    payment_not_applied: payment("warning"),
    payment_failed: payment("warning"),
    payment_review: payment("warning"),
    credit_released: payment("info"),
    refund_sent: refund("success"),
    refund_processed: refund("success"),
    refund_delayed: refund("warning"),
    billing_document_sent: billing("info"),
    billing_document_payment: billing("success"),
    org_admin_request: team("info"),
    org_admin_request_approved: team("success"),
    org_admin_request_denied: team("warning"),
    org_invitation_declined: team("neutral"),
    role_changed: team("info"),
    member_removed: team("warning"),
    ownership_transferred: team("info"),
    support_reply: support("info"),
    account_warning: account("warning"),
    advertiser_welcome: news("neutral"),
    holiday_greeting: greeting("neutral"),
  },
  driver: {
    application_submitted: application("info"),
    application_approved: application("success"),
    application_rejected: application("warning"),
    application_changes_requested: application("warning"),
    payout_settled: payout("success"),
    payout_failed: payout("warning"),
    payout_details_changed: payout("warning"),
    driver_payout: payout("success"),
    sos_acknowledged: safety("info"),
    sos_resolved: safety("success"),
    sos_message: safety("info"),
    support_reply: support("info"),
    account_warning: account("warning"),
    driver_welcome: news("neutral"),
    holiday_greeting: greeting("neutral"),
  },
}

export function inboxKind(audience: NotificationAudience, type: string): InboxKind {
  return Object.hasOwn(INBOX_KINDS[audience], type) ? INBOX_KINDS[audience][type]! : UPDATE
}
