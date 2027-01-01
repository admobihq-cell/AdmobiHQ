import type { ReactElement } from "react"

import { AdvertiserReengagement } from "@/lib/email/templates/AdvertiserReengagement"
import { AdvertiserWelcome } from "@/lib/email/templates/AdvertiserWelcome"
import { CampaignFeedback } from "@/lib/email/templates/CampaignFeedback"
import { CampaignLive } from "@/lib/email/templates/CampaignLive"
import { CampaignWrapUp } from "@/lib/email/templates/CampaignWrapUp"
import { DriverPayout } from "@/lib/email/templates/DriverPayout"
import { DriverWelcome } from "@/lib/email/templates/DriverWelcome"
import { FlightEndingSoon } from "@/lib/email/templates/FlightEndingSoon"
import { AdminAlert } from "@/lib/email/templates/AdminAlert"
import { AdvertiserOrgInvite } from "@/lib/email/templates/AdvertiserOrgInvite"
import { BillingDocumentSent } from "@/lib/email/templates/BillingDocumentSent"
import { CampaignConfirmation } from "@/lib/email/templates/CampaignConfirmation"
import { CampaignDecision } from "@/lib/email/templates/CampaignDecision"
import { CampaignSubmitted } from "@/lib/email/templates/CampaignSubmitted"
import { DriverApplicationDecision } from "@/lib/email/templates/DriverApplicationDecision"
import { DriverApplicationSubmitted } from "@/lib/email/templates/DriverApplicationSubmitted"
import { DriverConfirmation } from "@/lib/email/templates/DriverConfirmation"
import { FleetPartnerConfirmation } from "@/lib/email/templates/FleetPartnerConfirmation"
import { MediaKitDelivery } from "@/lib/email/templates/MediaKitDelivery"
import { HolidayGreeting } from "@/lib/email/templates/HolidayGreeting"
import { OrgDeleted } from "@/lib/email/templates/OrgDeleted"
import { MoneyUpdate } from "@/lib/email/templates/MoneyUpdate"
import { OutreachMessage } from "@/lib/email/templates/OutreachMessage"
import { PaymentReceipt } from "@/lib/email/templates/PaymentReceipt"
import { ReportSummary } from "@/lib/email/templates/ReportSummary"
import { SafetyIncidentAlert } from "@/lib/email/templates/SafetyIncidentAlert"
import { SupportCaseConfirmation } from "@/lib/email/templates/SupportCaseConfirmation"
import { SupportCaseReply } from "@/lib/email/templates/SupportCaseReply"
import { PrivacyActivity } from "@/lib/email/templates/PrivacyActivity"

export type EmailFixture = {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  component: (props: any) => ReactElement
  props: Record<string, unknown>
  /** String props that carry meaning (enums, ids, URLs) and must not be
   * replaced with hostile text by the all-emails guard test. */
  keep?: readonly string[]
}

const LONG =
  "Nairobi Festive Season Mega Launch Week for the Kilimani and Westlands Corridor Taxi-Top Screens 2026 Edition Extended"
const UNBROKEN = "averyveryverylongcampaignnamewithnospacesatallthatwouldoverflowasmallphonescreen1234567890"

export const emailFixtures: Record<string, EmailFixture> = {}

/** Registers a fixture and its worst case: every free-text prop becomes a
 * 120-character string unless `worst` overrides it. */
function add(
  name: string,
  component: EmailFixture["component"],
  props: Record<string, unknown>,
  opts: { keep?: readonly string[]; worst?: Record<string, unknown> } = {},
) {
  const keep = opts.keep ?? []
  emailFixtures[name] = { component, props, keep }
  const worst = Object.fromEntries(
    Object.entries(props).map(([key, value]) => [
      key,
      typeof value === "string" && !keep.includes(key) ? LONG : value,
    ]),
  )
  emailFixtures[`${name}.worst-case`] = { component, props: { ...worst, ...opts.worst }, keep }
}

// Campaign
const decision = { keep: ["decision"] }
add("CampaignDecision.approved", CampaignDecision, { name: "Amina", campaignName: "Safaricom Festive Push", campaignId: 42, decision: "approved", reason: null }, decision)
add("CampaignDecision.approved-with-notes", CampaignDecision, { name: "Amina", campaignName: "Safaricom Festive Push", campaignId: 42, decision: "approved", reason: "Creative looks great. We booked the Westlands loop first." }, { ...decision, worst: { reason: `${UNBROKEN} ${LONG}`, name: UNBROKEN } })
add("CampaignDecision.changes_requested", CampaignDecision, { name: "Amina", campaignName: "Kilimani Launch Week", campaignId: 42, decision: "changes_requested", reason: "Creative is 4:3 — the taxi top needs 3:1 artwork." }, { ...decision, worst: { reason: `${UNBROKEN} ${LONG}`, name: UNBROKEN } })
add("CampaignDecision.rejected", CampaignDecision, { name: "Amina", campaignName: "Kilimani Launch Week", campaignId: 42, decision: "rejected", reason: "Out of inventory for that window." }, decision)
add("CampaignSubmitted", CampaignSubmitted, { name: "Amina", campaignName: "Kilimani Launch Week" }, { worst: { name: UNBROKEN } })
add("CampaignConfirmation", CampaignConfirmation, { name: "Amina", company: "Sunrise Foods" }, { worst: { name: UNBROKEN } })
add("MediaKitDelivery", MediaKitDelivery, { name: "Amina" }, { worst: { name: UNBROKEN } })

// Driver
add("DriverApplicationSubmitted", DriverApplicationSubmitted, { name: "Joseph" }, { worst: { name: UNBROKEN } })
add("DriverApplicationDecision.approved", DriverApplicationDecision, { name: "Joseph", decision: "approved", reason: null }, decision)
add("DriverApplicationDecision.changes_requested", DriverApplicationDecision, { name: "Joseph", decision: "changes_requested", reason: "The photo of your licence is blurry. Please upload it again." }, { ...decision, worst: { reason: `${UNBROKEN} ${LONG}` } })
add("DriverApplicationDecision.rejected", DriverApplicationDecision, { name: "Joseph", decision: "rejected", reason: "Vehicle is older than the programme allows." }, decision)
add("DriverConfirmation", DriverConfirmation, { name: "Joseph", city: "Nairobi" }, { worst: { name: UNBROKEN } })
add("FleetPartnerConfirmation", FleetPartnerConfirmation, { name: "Wanjiru", company: "Metro Cabs Ltd" }, { worst: { name: UNBROKEN } })

// Support
add("SupportCaseConfirmation", SupportCaseConfirmation, { name: "Amina", caseId: 1042, subject: "Creative upload keeps failing" }, { worst: { name: UNBROKEN } })
add("SupportCaseReply", SupportCaseReply, { name: "Amina", caseId: 1042, subject: "Creative upload keeps failing", reply: "Thanks for the screenshot. The file was 40 MB; please export it under 25 MB and try again.\n\nTell us if it still fails." }, { worst: { reply: `${UNBROKEN} ${LONG}` } })

// Privacy
add("PrivacyActivity.export", PrivacyActivity, { kind: "export", name: "Amina", when: "17 Dec 2026, 14:05 (Nairobi)", sections: ["Account", "Campaigns", "Billing"] }, { keep: ["kind"], worst: { name: UNBROKEN } })
add("PrivacyActivity.deletion", PrivacyActivity, { kind: "deletion", name: "Amina", when: "17 Dec 2026, 14:05 (Nairobi)" }, { keep: ["kind"] })

// Money
add("PaymentReceipt", PaymentReceipt, { amountKes: 48000, method: "M-Pesa", invoiceNumber: "INV-2026-0142", campaignName: "Safaricom Festive Push", paidAt: new Date("2026-12-06T09:30:00Z") })
add("PaymentReceipt.top-up", PaymentReceipt, { amountKes: 10000, method: "Card", invoiceNumber: "INV-2026-0143", campaignName: null, paidAt: new Date("2026-12-06T09:30:00Z") })
add("BillingDocumentSent.invoice", BillingDocumentSent, { kind: "invoice", number: "INV-2026-0142", customerName: "Sunrise Foods", totalKes: 48000, dueLabel: "21 Dec 2026", campaignName: "Safaricom Festive Push", hasAccount: true }, { keep: ["kind"] })
add("BillingDocumentSent.quote-prospect", BillingDocumentSent, { kind: "quote", number: "QUO-2026-0031", customerName: "Sunrise Foods", totalKes: 120000, dueLabel: "21 Dec 2026", campaignName: null, hasAccount: false }, { keep: ["kind"] })
add("MoneyUpdate.refund", MoneyUpdate, { title: "Your refund is on its way", body: "We've refunded KES 12,000 to your M-Pesa. It can take up to a day to show.", cta: { label: "View billing", href: "https://app.admobihq.com/billing" } })
add("MoneyUpdate.removed-from-team", MoneyUpdate, { title: "You were removed from Sunrise Foods", body: "You no longer have access to the campaigns, reports and billing of Sunrise Foods on Admobi. If you think this is a mistake, ask its owner to invite you again." }, { worst: { title: UNBROKEN } })
add("MoneyUpdate.no-action", MoneyUpdate, { title: "Payout details changed", body: "Your payout number was changed. If this wasn't you, contact support." })

// Internal and organisation
add("AdminAlert.campaign-submission", AdminAlert, { type: "campaign-submission", submitterName: "Amina Otieno", submitterEmail: "amina@sunrisefoods.co.ke", submitterPhone: "0712 345 678", submitterCompany: "Sunrise Foods", submitterCity: "Nairobi", additionalInfo: "Wants Westlands and CBD for two weeks.", reviewUrl: "https://ops.admobihq.com/campaigns/42" }, { keep: ["type", "reviewUrl"], worst: { submitterEmail: `${UNBROKEN}@${UNBROKEN}.co.ke` } })
add("AdminAlert.minimal", AdminAlert, { type: "driver", submitterName: "Joseph Mwangi", submitterEmail: "joseph@example.com" }, { keep: ["type"] })
add("SafetyIncidentAlert", SafetyIncidentAlert, { incidentId: 7, driverName: "Joseph Mwangi", driverPhone: "+254712345678", type: "accident", severity: "high", description: "Rear-ended at Museum Hill. Nobody hurt, car is blocking the lane.", mapsUrl: "https://maps.google.com/?q=-1.2741,36.8155", opsUrl: "https://ops.admobihq.com/safety/7" }, { keep: ["mapsUrl", "opsUrl"] })
add("SafetyIncidentAlert.no-fix", SafetyIncidentAlert, { incidentId: 8, driverName: "Joseph Mwangi", type: "other", severity: "low" })
add("AdvertiserOrgInvite", AdvertiserOrgInvite, { orgName: "Sunrise Foods", inviterName: "Amina Otieno", acceptUrl: "https://app.admobihq.com/invitations/abc123" }, { keep: ["acceptUrl"] })
add("OrgDeleted", OrgDeleted, { orgName: "Sunrise Foods", actorName: "Amina Otieno", when: "17 Dec 2026, 14:05 (Nairobi)" }, { worst: { orgName: UNBROKEN, actorName: UNBROKEN } })
add("OutreachMessage", OutreachMessage, { orgName: "Sunrise Foods", body: "Hi Ann,\n\nWe noticed you haven't launched a campaign yet and wanted to help.\n\nThe Admobi team", unsubscribeUrl: "https://app.admobihq.com/unsubscribe/abc" }, { keep: ["unsubscribeUrl"], worst: { body: `${UNBROKEN}\n\n${LONG}` } })

// New lifecycle emails
add("AdvertiserWelcome", AdvertiserWelcome, { name: "Amina" }, { worst: { name: UNBROKEN } })
add("DriverWelcome", DriverWelcome, { name: "Joseph" }, { worst: { name: UNBROKEN } })
add("OutreachMessage.picture", OutreachMessage, { orgName: "Sunrise Foods", body: "Hi Ann,\n\nNew areas are open.\n\nThe Admobi team", image: { url: "https://admobihq.com/og.png", alt: "A taxi screen in Westlands" }, unsubscribeUrl: "https://app.admobihq.com/unsubscribe/abc" }, { keep: ["unsubscribeUrl"] })
add("HolidayGreeting.picture", HolidayGreeting, { title: "Happy Jamhuri Day", body: "Hi Amina,\n\nWe wish you a happy Jamhuri Day.\n\nThe Admobi team", image: { url: "https://admobihq.com/og.png", alt: "The Kenyan flag" } })
add("HolidayGreeting", HolidayGreeting, { title: "Happy Jamhuri Day", body: "Hi Amina,\n\nToday Kenya celebrates becoming a republic. We wish you a happy Jamhuri Day.\n\nThe Admobi team" }, { worst: { title: UNBROKEN, body: `${UNBROKEN}\n\n${LONG}` } })
add("CampaignLive", CampaignLive, { name: "Amina", campaignName: "Safaricom Festive Push", campaignId: 42, startsToday: true, areas: "CBD, Westlands", dates: "8 – 21 Dec", days: 14, playsBooked: 12600 }, { worst: { campaignName: UNBROKEN, areas: UNBROKEN, days: 365, playsBooked: 1184200000 } })
add("CampaignLive.booking", CampaignLive, { name: "Amina", campaignName: "Kilimani Launch Week", campaignId: 42, startsToday: false, areas: "Kilimani", dates: "8 – 14 Dec", days: 7, playsBooked: null, url: "https://app.admobihq.com/booking/abc", booking: { id: 42, name: "Kilimani Launch Week" } }, { keep: ["url"], worst: { campaignName: UNBROKEN } })
add("CampaignWrapUp", CampaignWrapUp, { name: "Amina", campaignName: "Safaricom Festive Push", campaignId: 42, areas: "CBD, Westlands", dates: "8 – 21 Dec", playsBooked: 12600, playsDelivered: null, spent: "KES 84,000", artwork: "Festive hero.png", attached: true }, { worst: { campaignName: UNBROKEN, areas: UNBROKEN, artwork: `${UNBROKEN} ${LONG}`, playsBooked: 1184200000 } })
add("CampaignWrapUp.booking", CampaignWrapUp, { name: "Amina", campaignName: "Kilimani Launch Week", campaignId: 42, areas: "Kilimani", dates: "8 – 14 Dec", playsBooked: 6300, playsDelivered: null, url: "https://app.admobihq.com/booking/abc", booking: { id: 42, name: "Kilimani Launch Week" } }, { keep: ["url"], worst: { campaignName: UNBROKEN } })
add("ReportSummary.monthly", ReportSummary, { name: "Amina", title: "Your December 2026 report", intro: "Here is how December 2026 went for Sunrise Foods. The full report is attached.", rows: [{ label: "Top-ups", value: "KES 100,000" }, { label: "Closing balance", value: "KES 16,000" }, { label: "Campaigns that ran", value: "1" }], campaigns: [{ label: "Safaricom Festive Push", value: "8 – 21 Dec, 12,600 plays booked" }], note: "Delivery isn't measured yet.", cta: { label: "Open reports", href: "https://app.admobihq.com/reports" } }, { keep: ["cta"], worst: { title: UNBROKEN, intro: LONG, campaigns: Array.from({ length: 25 }, () => ({ label: UNBROKEN, value: UNBROKEN })) } })
add("DriverPayout", DriverPayout, { name: "Joseph", amount: "KES 4,200", period: "1–7 Dec", reference: "PAY-77" }, { worst: { amount: "KES 12,345,678.90", reference: UNBROKEN } })
add("FlightEndingSoon", FlightEndingSoon, { name: "Amina", campaignName: "Safaricom Festive Push", campaignId: 42, endsOn: "21 Dec 2026" }, { worst: { campaignName: UNBROKEN } })
add("CampaignFeedback", CampaignFeedback, { name: "Amina", campaignName: "Safaricom Festive Push", feedbackUrl: "https://admobihq.com/feedback/abc" }, { keep: ["feedbackUrl"], worst: { campaignName: UNBROKEN } })
add("AdvertiserReengagement", AdvertiserReengagement, { name: "Amina", lastCampaignName: "Safaricom Festive Push" }, { worst: { lastCampaignName: UNBROKEN } })
add("AdvertiserReengagement.first-time", AdvertiserReengagement, { name: "Amina" }, { worst: { name: UNBROKEN } })
