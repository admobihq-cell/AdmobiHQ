import fs from "node:fs"
import path from "node:path"

/**
 * The endpoint catalogue behind the landing page (app/page.tsx).
 *
 * Paths and methods are read from the route files under app/v1, so the page
 * cannot drift from what is deployed. Only the one-line notes are written by
 * hand; route-catalog.test.ts fails when a route has no note, which is the
 * prompt to describe a new endpoint here.
 */

export type HttpMethod = "GET" | "POST" | "PATCH" | "PUT" | "DELETE"
export type AudienceId = "public" | "ops" | "customer" | "driver" | "system"

export type Endpoint = { path: string; methods: HttpMethod[]; note?: string }
export type ResourceGroup = { name: string; endpoints: Endpoint[] }
export type AudienceGroup = {
  id: AudienceId
  title: string
  auth: string
  description: string
  resources: ResourceGroup[]
  count: number
}

const METHOD_ORDER: HttpMethod[] = ["GET", "POST", "PATCH", "PUT", "DELETE"]

const AUDIENCES: Omit<AudienceGroup, "resources" | "count">[] = [
  {
    id: "public",
    title: "Public",
    auth: "No session",
    description:
      "Marketing forms, app launch config and support. CORS-enabled and rate-limited; a few accept an identity or push token in the body.",
  },
  {
    id: "ops",
    title: "Ops console",
    auth: "Ops Clerk session",
    description:
      "The internal console and ops mobile app. Each route checks the caller's role permission for the resource it touches.",
  },
  {
    id: "customer",
    title: "Advertiser app",
    auth: "Customer Clerk session",
    description:
      "Self-service for advertisers on web and mobile. Scoped to the caller's organization and their role within it.",
  },
  {
    id: "driver",
    title: "Driver app",
    auth: "Driver Clerk session",
    description: "Self-service for drivers: profile, documents, inboxes and SOS incidents.",
  },
  {
    id: "system",
    title: "System",
    auth: "None or cron secret",
    description: "Uptime probes and scheduled jobs.",
  },
]

const SYSTEM_PATHS = new Set([
  "/v1/health",
  "/v1/push-receipts/check",
  "/v1/cron/finance-daily",
  "/v1/cron/booking-reminders",
  "/v1/cron/holiday-greetings",
  "/v1/cron/lifecycle-daily",
  "/v1/cron/reports-daily",
  "/v1/cron/privacy-retention",
  "/v1/payments/paystack/webhook",
  "/v1/payments/paystack/transfer-approval",
])

/** Section titles by first path segment. Key order is display order; unlisted segments follow, title-cased. */
const RESOURCE_LABELS: Record<string, string> = {
  me: "Session",
  stats: "Dashboard",
  leads: "Leads",
  fleet: "Fleet",
  drivers: "Drivers",
  waitlist: "Waitlist",
  "media-kit": "Media kit",
  campaigns: "Campaigns",
  "advertiser-orgs": "Advertiser organizations",
  "driver-applications": "Driver applications",
  "safety-incidents": "Safety incidents",
  support: "Support",
  notifications: "Notifications",
  announcements: "Announcements",
  "mobile-announcements": "Mobile announcements",
  "push-tokens": "Push tokens",
  "driver-push-tokens": "Push tokens",
  team: "Team",
  roles: "Roles",
  users: "Platform users",
  flags: "Platform flags",
  pauses: "Pause switches",
  audit: "Activity log",
  ops: "Document export",
  org: "Organization",
  profile: "Profile",
  documents: "Documents",
  sos: "SOS",
  config: "Config",
  health: "Health",
  "push-receipts": "Push receipts",
}

const NOTES: Record<string, string> = {
  // Public
  "/v1/public/leads": "Campaign and fleet-partner enquiry forms",
  "/v1/public/drivers": "Driver enrolment form",
  "/v1/public/waitlist": "Waitlist signup",
  "/v1/public/media-kit": "Media kit request",
  "/v1/public/config": "Platform flags the apps read on launch",
  "/v1/public/announcements": "Announcement poll",
  "/v1/public/support": "Open a support case; listing your own needs an identity token",
  "/v1/public/support/[id]": "Read one support case",
  "/v1/public/support/[id]/messages": "Reply on a support case",
  "/v1/public/bookings/[token]": "Booking page for a customer without an account; the link is the credential",
  "/v1/public/bookings/[token]/checkout": "Start paying for a booking",
  "/v1/public/bookings/[token]/payments/[reference]": "Payment status after returning from Paystack",
  "/v1/public/bookings/[token]/uploads": "Signed upload for booking artwork",
  "/v1/public/bookings/[token]/creatives": "Add artwork from the booking page",
  "/v1/public/bookings/[token]/creatives/[creativeId]": "Remove artwork added from the booking page",
  "/v1/public/bookings/[token]/submit": "Send a paid booking to review",
  "/v1/public/bookings/[token]/account": "Email the customer a link to create their account",
  "/v1/public/campaign-reports/[token]": "A campaign report opened from a share link, without money; the link is the credential",
  "/v1/public/campaign-reports/[token]/pdf": "The shared campaign report as a PDF, without money",
  "/v1/public/campaign-feedback/[token]": "Read or answer a feedback request; the link is the credential",
  "/v1/public/unsubscribe/[token]": "Show one email choice, and turn it off; opening it changes nothing",
  "/v1/public/payment-return": "Where Paystack sends phone payers; opens the advertiser app",
  "/v1/public/push-tokens": "Register an advertiser device for push",
  "/v1/public/driver-push-tokens": "Register a driver device for push",

  // Ops console
  "/v1/me": "Caller's role and permissions",
  "/v1/stats": "Overview stats and submissions over time",
  "/v1/leads": "List and create leads",
  "/v1/leads/[id]": "Read, update or delete a lead",
  "/v1/leads/bulk": "Bulk delete or status change",
  "/v1/fleet": "List and create fleet partners",
  "/v1/fleet/[id]": "Read, update or delete a fleet partner",
  "/v1/fleet/bulk": "Bulk delete or status change",
  "/v1/drivers": "List and create drivers",
  "/v1/drivers/[id]": "Read, update or delete a driver",
  "/v1/drivers/bulk": "Bulk delete or status change",
  "/v1/waitlist": "List and create waitlist entries",
  "/v1/waitlist/[id]": "Read, update or delete a waitlist entry",
  "/v1/waitlist/bulk": "Bulk delete or status change",
  "/v1/media-kit": "List and create media kit requests",
  "/v1/media-kit/[id]": "Read, update or delete a media kit request",
  "/v1/media-kit/bulk": "Bulk delete or status change",
  "/v1/campaigns": "List advertiser campaigns",
  "/v1/campaigns/[id]": "Read one campaign",
  "/v1/campaigns/[id]/review": "Approve or reject a submitted campaign",
  "/v1/campaigns/board": "Every non-draft campaign grouped by stage for the ops board, 50 per column",
  "/v1/campaigns/bulk-review": "Approve or reject several submitted campaigns at once",
  "/v1/campaigns/[id]/slots": "Book space for an approved campaign that has none",
  "/v1/campaigns/[id]/creatives/[creativeId]/file": "Stream a campaign creative",
  "/v1/campaigns/[id]/creative-changes/[changeId]": "Approve or reject new artwork for a running campaign, or mark it loaded",
  "/v1/campaigns/[id]/creative-changes/[changeId]/file": "Stream the new artwork waiting on a change",
  "/v1/advertiser-orgs": "List advertiser organizations",
  "/v1/advertiser-orgs/[id]": "Read one advertiser organization",
  "/v1/advertiser-orgs/[id]/restrictions": "Suspend an organization (ops admin)",
  "/v1/advertiser-orgs/[id]/restrictions/[restrictionId]/lift": "Lift an organization's suspension (ops admin)",
  "/v1/advertiser-orgs/[id]/notes": "Add a staff note, or send the organization a warning (ops admin)",
  "/v1/advertiser-orgs/[id]/members/[memberId]/restore": "Put a removed member back (ops admin)",
  "/v1/advertiser-orgs/[id]/invitations/[invitationId]/resend": "Email a pending invitation again with a new link (ops admin)",
  "/v1/advertiser-orgs/[id]/transfer-ownership": "Move ownership to another member, with a reason (ops admin)",
  "/v1/driver-applications": "List driver applications",
  "/v1/driver-applications/[id]": "Read one driver application",
  "/v1/driver-applications/bulk-review": "Approve or reject several driver applications at once",
  "/v1/driver-applications/[id]/review": "Approve or reject a driver application",
  "/v1/driver-applications/[id]/documents/[docId]/file": "Stream an application document",
  "/v1/safety-incidents": "List SOS incidents, or log one for a driver who phones",
  "/v1/safety-incidents/drivers": "Find a driver by name or phone for the SOS form",
  "/v1/safety-incidents/[id]": "Read an incident; acknowledge or resolve it",
  "/v1/safety-incidents/[id]/messages": "Message the driver on an incident",
  "/v1/safety-incidents/[id]/photos/[photoId]/file": "Stream an incident photo",
  "/v1/support": "List support cases",
  "/v1/support/[id]": "Read or update a support case",
  "/v1/support/[id]/messages": "Reply on a support case",
  "/v1/notifications": "List announcement broadcasts",
  "/v1/notifications/[id]": "Remove a broadcast from the feed",
  "/v1/notifications/broadcast": "Send an announcement; also callable by cron",
  "/v1/notifications/broadcast-image": "Upload an announcement image",
  "/v1/notifications/broadcast-orgs": "Message chosen advertiser organizations by in-app notice, push and email",
  "/v1/notifications/broadcast-orgs/preview": "Count the people and organizations an org message would reach",
  "/v1/notifications/broadcast-orgs/orgs": "Search organizations for an org message, or name a pre-filled selection",
  "/v1/push-tokens": "Register or remove an ops device for push",
  "/v1/team": "List ops members and invite one",
  "/v1/team/[userId]": "Change a member's role or remove them",
  "/v1/team/invitations/[invitationId]": "Revoke a pending invitation",
  "/v1/roles": "List and create ops roles",
  "/v1/roles/[roleId]": "Update or delete an ops role",
  "/v1/users": "Search drivers or advertisers by account",
  "/v1/users/[type]/[id]": "One person: details, restrictions, notes and history (ops admin)",
  "/v1/users/[type]/[id]/restrictions": "Ban or suspend a person (ops admin), or hold a driver's payouts",
  "/v1/users/[type]/[id]/restrictions/[restrictionId]/lift": "Lift a ban, suspension or payout hold",
  "/v1/users/[type]/[id]/sign-out": "Sign a person out everywhere (ops admin)",
  "/v1/users/[type]/[id]/notes": "Add a staff note, or send the person a warning (ops admin)",
  "/v1/saved-views": "List and save your own filters for an ops list",
  "/v1/saved-views/[id]": "Rename, change or delete one of your saved views",
  "/v1/flags": "Read and set platform flags",
  "/v1/pauses": "Pause or resume payments, payouts, bookings and driver sign-ups",
  "/v1/audit": "Paginated audit events",
  "/v1/ops/alerts": "Read and change your own alert settings",
  "/v1/ops/alerts/test": "Send yourself a test alert",
  "/v1/ops/company": "Admobi's own details printed on invoices and quotes",
  "/v1/ops/company/sample": "Sample invoice PDF from unsaved company details",
  "/v1/ops/health": "Scheduled jobs, their latest runs, and which services are set up",
  "/v1/ops/documents/export": "Render a table export as PDF or Excel",
  "/v1/ops/exports": "Export every row matching a list's filters as CSV, Excel or PDF",
  "/v1/ops/media": "Files in the ops Media Manager: find them, or save an upload",
  "/v1/ops/media/uploads": "Sign a direct upload of a new file to storage",
  "/v1/ops/media/[id]": "Rename, describe, move or delete an ops file",
  "/v1/ops/media/[id]/file": "Stream an ops file",
  "/v1/ops/media/[id]/star": "Star or unstar an ops file for yourself",
  "/v1/ops/media/[id]/message-picture": "Get an ops file ready for an announcement or a greeting",
  "/v1/ops/media/folders": "List and create folders in the ops Media Manager",
  "/v1/ops/media/folders/[id]": "Rename or delete a folder in the ops Media Manager",
  "/v1/ops/holidays": "Holiday greetings for the coming 12 months, or add one",
  "/v1/ops/holidays/[id]": "Change a holiday greeting: on or off, channels, audience, wording and picture",
  "/v1/ops/holidays/[id]/confirm": "Confirm the date of a holiday; today sends at once, or from 8 am",
  "/v1/ops/holidays/[id]/skip": "Skip a holiday greeting this year",
  "/v1/ops/holidays/[id]/preview": "How a holiday greeting looks and how many people would get it",
  "/v1/ops/finance/transactions": "Record a wallet ledger entry by hand",
  "/v1/ops/payments/refunds": "Refund unused credit to the original Paystack payments",
  "/v1/ops/payments/balance": "Live Paystack balance",
  "/v1/ops/payments/unseen": "Settled payments ops has not looked at yet: count, and mark them seen",
  "/v1/ops/finance/overview": "Finances overview: revenue, money in, funds held and margin",
  "/v1/ops/finance/ledger": "Finances ledger rows and totals for a range",
  "/v1/ops/finance/wallets": "Finances: each organization's balance and committed budget",
  "/v1/ops/finance/payouts": "Finances: driver payouts by status for a range",
  "/v1/ops/finance/attention": "Finances: payments and payouts that need a person",
  "/v1/ops/finance/record-options": "Organizations and campaigns for the record and refund forms",
  "/v1/ops/finance/tool-costs": "Monthly KES run-rate of paid-for tools",
  "/v1/ops/campaign-calendar": "Campaigns by date and how full each area is, for the ops calendar",
  "/v1/ops/area-capacity": "Hours screens spend in each area and time of day; the space for sale",
  "/v1/ops/dashboards/campaigns": "Campaigns dashboard: pipeline, delivery and inventory tabs",
  "/v1/ops/dashboards/fleet": "Fleet dashboard: drivers, applications and payouts",
  "/v1/ops/dashboards/advertisers": "Advertisers dashboard: new, live and at-risk organizations",
  "/v1/ops/dashboards/support": "Support dashboard: open cases, oldest, and safety incidents",
  "/v1/ops/action-queue": "The header bell: counts that need someone, per permission",
  "/v1/ops/integrations": "Integrations ledger: tools and subscriptions with monthly USD/KES totals (ops admin)",
  "/v1/ops/integrations/seed": "Load the starter list into an empty ledger (ops admin)",
  "/v1/ops/integrations/[id]": "Edit or remove one integration (ops admin)",
  "/v1/ops/paystack/[resource]": "Live Paystack summary, transactions, settlements, transfers, refunds or disputes, matched to our records",
  "/v1/ops/paystack/sync": "Re-check one Paystack payment, or import Paystack refunds",
  "/v1/ops/paystack/export": "Paystack's transaction CSV export link",
  "/v1/ops/announcement-templates": "List or create reusable announcement and outreach templates",
  "/v1/ops/announcement-templates/[id]": "Edit or archive an announcement template",
  "/v1/ops/bookings": "Bookings waiting on a customer, or book a campaign for someone without an account",
  "/v1/ops/bookings/customers": "Who a caller may already be, by email, phone or name",
  "/v1/ops/bookings/[id]": "One booking; change its details, contact or hold",
  "/v1/ops/bookings/[id]/link": "A no-login link to the booking page, to copy or email",
  "/v1/ops/bookings/[id]/cancel": "Cancel a booking and free its space",
  "/v1/ops/bookings/[id]/payments": "Record a bank or M-Pesa payment and pay for the booking with it",
  "/v1/ops/bookings/[id]/submit": "Send a paid booking to review",
  "/v1/ops/bookings/[id]/uploads": "Signed upload for artwork sent to ops",
  "/v1/ops/bookings/[id]/creatives": "Add artwork to a booking",
  "/v1/ops/bookings/[id]/creatives/[creativeId]": "Remove artwork from a booking",
  "/v1/ops/billing-documents": "List quotes and invoices written by ops, or create one",
  "/v1/ops/billing-documents/options": "Organizations, campaigns and default copy for the quote/invoice editor",
  "/v1/ops/billing-documents/[id]": "One quote or invoice; edit while it is a draft",
  "/v1/ops/billing-documents/[id]/status": "Send, accept, decline or void a quote or invoice",
  "/v1/ops/billing-documents/[id]/convert": "Turn a sent or accepted quote into a draft invoice",
  "/v1/ops/billing-documents/[id]/payments": "Record a manual payment against an invoice (not the wallet)",
  "/v1/ops/billing-documents/[id]/pdf": "Quote or invoice PDF download",
  "/v1/ops/billing-documents/preview": "Live PDF preview of unsaved quote/invoice editor state",

  // Advertiser app
  "/v1/customer/slots": "Free space per area, day and time of day",
  "/v1/customer/campaigns": "List and create campaigns",
  "/v1/customer/campaigns/[id]": "Read, edit or delete a campaign",
  "/v1/customer/campaigns/[id]/submit": "Submit a campaign for review",
  "/v1/customer/campaigns/[id]/withdraw": "Withdraw a campaign before it starts and release its budget hold",
  "/v1/customer/campaigns/[id]/checkout": "Pay what the balance doesn't cover, then submit",
  "/v1/customer/campaigns/[id]/creatives": "Upload a creative",
  "/v1/customer/campaigns/[id]/creatives/[creativeId]": "Remove a creative",
  "/v1/customer/campaigns/[id]/creatives/[creativeId]/file": "Stream a creative",
  "/v1/customer/campaigns/[id]/duplicate": "Copy a campaign into a new draft, extend it or add budget to it",
  "/v1/customer/campaigns/[id]/creative-changes": "Send new artwork for a running campaign",
  "/v1/customer/campaigns/[id]/creative-changes/[changeId]": "Cancel an artwork change",
  "/v1/customer/campaigns/[id]/proof-of-play": "Proof-of-play PDF for an approved campaign",
  "/v1/customer/campaigns/statement": "Statement PDF of campaigns, budgets and totals",
  "/v1/customer/finance/summary": "Funds, spend and funding status for the organization",
  "/v1/customer/finance/transactions": "Wallet ledger with filters, paging and CSV export",
  "/v1/customer/finance/invoices": "List the organization's invoices",
  "/v1/customer/finance/invoices/[id]/pdf": "Invoice PDF",
  "/v1/customer/finance/documents": "Quotes and invoices ops has sent to the organization",
  "/v1/customer/finance/documents/[id]/pdf": "Quote or invoice PDF",
  "/v1/customer/finance/documents/[id]/checkout": "Pay what is still owed on an invoice through Paystack",
  "/v1/customer/finance/documents/[id]/decision": "Accept or decline a quote",
  "/v1/customer/finance/statements": "Monthly wallet statements",
  "/v1/customer/finance/statements/[month]/pdf": "Monthly wallet statement PDF",
  "/v1/customer/payments/top-up": "Top up the balance through Paystack",
  "/v1/customer/payments/refund-request": "Ask ops to refund unused credit (opens a billing support case)",
  "/v1/customer/payments/[reference]": "Status of a Paystack payment",
  "/v1/customer/reports/overview": "Delivery headline numbers, pacing and campaign health",
  "/v1/customer/reports/delivery": "Plays scheduled, delivered and missed, with CSV export",
  "/v1/customer/reports/audience": "Market and daypart reach and impressions",
  "/v1/customer/search": "Search the organization's own records the caller may see (command palette)",
  "/v1/customer/live": "Server-sent live events for the caller and their organization (ids only)",
  "/v1/driver/search": "Search the driver's own payouts, cases, SOS reports, documents and notifications (command palette)",
  "/v1/customer/reports/spend": "Spend, cost per 1,000 and budget burn",
  "/v1/customer/reports/campaigns": "Campaign report rows with health, with CSV export",
  "/v1/customer/reports/campaigns/[id]": "Full report for one campaign",
  "/v1/customer/reports/campaigns/[id]/pdf": "Campaign report PDF",
  "/v1/customer/reports/campaigns/[id]/share-links": "List and create read-only links to a campaign report",
  "/v1/customer/reports/campaigns/[id]/share-links/[linkId]": "Cancel a report link",
  "/v1/customer/saved-views": "List and save your own report filters",
  "/v1/customer/saved-views/[id]": "Rename, change or delete one of your saved views",
  "/v1/customer/media": "List Media Manager files and upload one",
  "/v1/customer/media/uploads": "Sign a direct upload of a new file to storage",
  "/v1/customer/media/[id]": "Rename, move or delete a Media Manager file",
  "/v1/customer/media/[id]/file": "Stream a Media Manager file",
  "/v1/customer/media/[id]/star": "Star or unstar a Media Manager file",
  "/v1/customer/media/folders": "List and create Media Manager folders",
  "/v1/customer/media/folders/[id]": "Rename or delete a Media Manager folder",
  "/v1/customer/org": "Read and update the organization",
  "/v1/customer/org/report-settings": "Who gets the monthly and campaign reports",
  "/v1/customer/org/activity": "Organization activity feed",
  "/v1/customer/org/members": "List members and invite one",
  "/v1/customer/org/members/[id]": "Change a member's role or remove them",
  "/v1/customer/org/roles": "List and create organization roles",
  "/v1/customer/org/roles/[roleId]": "Update or delete an organization role",
  "/v1/customer/org/invitations/[invitationId]": "Revoke a pending invitation",
  "/v1/customer/org/invitations/accept/[token]": "Preview and accept an invitation",
  "/v1/customer/org/invitations/decline/[token]": "Decline an invitation",
  "/v1/customer/org/admin-requests": "List admin-access requests and file one",
  "/v1/customer/org/admin-requests/[id]": "Approve or deny an admin-access request",
  "/v1/customer/org/leave": "Leave the organization",
  "/v1/customer/org/transfer-ownership": "Hand ownership to another member",
  "/v1/customer/org/delete-organization": "Delete the organization",
  "/v1/customer/support-links": "Records a support request can be tagged with",
  "/v1/customer/org/deletion-status": "Whether the caller can delete their account, and what blocks deleting the org",
  "/v1/customer/privacy/export": "Download your personal data as a PDF (identity re-check)",
  "/v1/customer/privacy/exports": "When you downloaded your personal data, and what was in it",
  "/v1/customer/privacy/account": "Delete your own account (identity re-check)",
  "/v1/customer/notifications": "Notification inbox",
  "/v1/customer/notifications/[id]": "Mark one notification read or unread",
  "/v1/customer/notifications/read": "Mark all notifications read",
  "/v1/customer/notification-preferences": "Read and change which optional messages you get",
  "/v1/customer/account-status": "Whether you or your organization are restricted, and why",
  "/v1/customer/announcements": "Announcement inbox on web",
  "/v1/customer/announcements/[id]": "Mark one announcement read or unread",
  "/v1/customer/announcements/read": "Mark all announcements read",
  "/v1/customer/mobile-announcements": "Announcement inbox on mobile",
  "/v1/customer/mobile-announcements/[id]": "Mark one announcement read or unread",
  "/v1/customer/mobile-announcements/read": "Mark all announcements read",

  // Driver app
  "/v1/driver/live": "Server-sent live events for the signed-in driver (ids only)",
  "/v1/driver/profile": "Read and edit the driver profile",
  "/v1/driver/profile/submit": "Submit the profile for review",
  "/v1/driver/documents": "Upload a profile document",
  "/v1/driver/documents/[id]": "Remove a document",
  "/v1/driver/documents/[id]/file": "Stream a document",
  "/v1/driver/sos": "Raise an SOS and list your own",
  "/v1/driver/sos/[id]": "Read or cancel an SOS",
  "/v1/driver/sos/[id]/location": "Send a fresh location ping",
  "/v1/driver/sos/[id]/messages": "Message ops on an SOS",
  "/v1/driver/sos/[id]/photos": "Attach a photo to an SOS",
  "/v1/driver/notifications": "Notification inbox",
  "/v1/driver/notifications/[id]": "Mark one notification read or unread",
  "/v1/driver/notifications/read": "Mark all notifications read",
  "/v1/driver/notification-preferences": "Read and change which optional messages you get",
  "/v1/driver/account-status": "Whether your account is restricted, and why",
  "/v1/driver/announcements": "Announcement inbox on web",
  "/v1/driver/announcements/[id]": "Mark one announcement read or unread",
  "/v1/driver/announcements/read": "Mark all announcements read",
  "/v1/driver/mobile-announcements": "Announcement inbox on mobile",
  "/v1/driver/mobile-announcements/[id]": "Mark one announcement read or unread",
  "/v1/driver/mobile-announcements/read": "Mark all announcements read",
  "/v1/driver/privacy/export": "Download your personal data as a PDF (identity re-check)",
  "/v1/driver/privacy/exports": "When you downloaded your personal data, and what was in it",
  "/v1/driver/privacy/account": "Delete your driver account (identity re-check)",

  // System
  "/v1/health": "Service status JSON for uptime checks",
  "/v1/push-receipts/check": "Nightly Expo push receipt reconciliation",
  "/v1/cron/booking-reminders": "Morning reminders for unpaid bookings and missing artwork",
  "/v1/cron/holiday-greetings": "Daily holiday greetings and date reminders",
  "/v1/cron/lifecycle-daily": "Daily campaign messages, feedback requests and win-back",
  "/v1/cron/reports-daily": "Daily check for monthly and end-of-campaign reports that are due",
  "/v1/cron/finance-daily": "Nightly payment reconciliation, daily spend and finance digest",
  "/v1/cron/privacy-retention": "Weekly privacy retention: stale driver documents and old incident data",
  "/v1/payments/paystack/webhook": "Paystack webhook (signed)",
  "/v1/payments/paystack/transfer-approval": "Paystack transfer approval: allow only queued payouts",
  "/v1/ops/payouts": "Driver payout run for a month: list and save amounts",
  "/v1/ops/payouts/disburse": "Send payouts through Paystack Transfers",
  "/v1/ops/search": "Search records the caller's permissions allow (command palette)",
  "/v1/ops/live": "Server-sent live events for ops queues (ids only)",
  "/v1/ops/payouts/[id]/retry": "Resend a failed payout",
  "/v1/driver/payout-banks": "Kenyan banks for payout details",
  "/v1/driver/payout-details": "Change where an approved driver's payouts go, after an identity check",
  "/v1/driver/payouts": "The driver's own payouts and totals",
}

function audienceOf(routePath: string): AudienceId {
  if (SYSTEM_PATHS.has(routePath)) return "system"
  if (routePath.startsWith("/v1/public/")) return "public"
  if (routePath.startsWith("/v1/customer/")) return "customer"
  if (routePath.startsWith("/v1/driver/")) return "driver"
  return "ops"
}

/** First segment after /v1, skipping the audience prefix. */
function resourceOf(routePath: string, audience: AudienceId): string {
  const segments = routePath.split("/").slice(2)
  const prefixed = audience === "public" || audience === "customer" || audience === "driver"
  return segments[prefixed ? 1 : 0] ?? ""
}

const titleCase = (segment: string) =>
  segment.charAt(0).toUpperCase() + segment.slice(1).replaceAll("-", " ")

function readMethods(file: string): HttpMethod[] {
  const source = fs.readFileSync(file, "utf8")
  return METHOD_ORDER.filter((method) =>
    new RegExp(`export\\s+(?:async\\s+function|const)\\s+${method}\\b`).test(source)
  )
}

export function discoverEndpoints(appDir = path.join(process.cwd(), "app")): Endpoint[] {
  const entries = fs.readdirSync(path.join(appDir, "v1"), { recursive: true, encoding: "utf8" })
  return entries
    .map((entry) => entry.replaceAll("\\", "/"))
    .filter((entry) => /(^|\/)route\.tsx?$/.test(entry))
    .map((entry) => {
      const routePath = `/v1/${entry.replace(/\/?route\.tsx?$/, "")}`.replace(/\/$/, "")
      return {
        path: routePath,
        methods: readMethods(path.join(appDir, "v1", entry)),
        note: NOTES[routePath],
      }
    })
    .sort((a, b) => a.path.localeCompare(b.path))
}

export function buildCatalog(endpoints = discoverEndpoints()): AudienceGroup[] {
  const order = Object.keys(RESOURCE_LABELS)
  const rank = (key: string) => (order.includes(key) ? order.indexOf(key) : order.length)

  return AUDIENCES.map((audience) => {
    const own = endpoints.filter((endpoint) => audienceOf(endpoint.path) === audience.id)
    const keys = [...new Set(own.map((endpoint) => resourceOf(endpoint.path, audience.id)))].sort(
      (a, b) => rank(a) - rank(b) || a.localeCompare(b)
    )
    return {
      ...audience,
      count: own.length,
      resources: keys.map((key) => ({
        name: RESOURCE_LABELS[key] ?? titleCase(key),
        endpoints: own.filter((endpoint) => resourceOf(endpoint.path, audience.id) === key),
      })),
    }
  }).filter((audience) => audience.count > 0)
}
