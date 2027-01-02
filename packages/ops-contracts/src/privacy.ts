/**
 * What personal data Admobi holds, why, for how long, and who processes it on
 * our behalf. The one source for the public privacy policy (apps/web /privacy),
 * the "How we process your data" section of the personal data export PDF, and
 * the retention cron (apps/api/app/v1/cron/privacy-retention). Change a promise
 * here and all three move together, so the policy never says something the code
 * doesn't do.
 *
 * Written for the Kenya Data Protection Act, 2019.
 */

export const PRIVACY_POLICY_UPDATED = "2027-01-02"

export const PRIVACY_CONTACT_EMAIL = "victor@admobihq.com"

/** The regulator a data subject may complain to (DPA 2019 s.56). */
export const ODPC = {
  name: "Office of the Data Protection Commissioner (ODPC)",
  website: "https://www.odpc.go.ke",
} as const

/**
 * Retention periods the cron enforces. Anything not listed here is kept "until
 * you delete your account" or under a legal obligation, as each category says.
 */
export const RETENTION = {
  /** Driver documents on an application left in draft, waiting for changes or rejected, untouched this long. */
  abandonedDriverApplicationMonths: 12,
  /** Photos, GPS coordinates, the place given and the phone number on a safety incident, counted from when it closed. */
  closedSafetyIncidentMonths: 36,
  /** Name, phone, email and artwork on a booking ops made that was never paid for, untouched this long. */
  unpaidBookingDays: 90,
  /** The scrambled address on the record of an email to a booking contact without an account. Kept longer while the campaign runs. */
  messageAddressDays: 90,
  /** Tax and payment records (Tax Procedures Act, 2015 s.23). Never purged by the cron. */
  financialRecordYears: 5,
} as const

export type LawfulBasis =
  | "contract"
  | "legal_obligation"
  | "legitimate_interest"
  | "consent"
  | "vital_interest"

export const LAWFUL_BASIS_LABELS: Record<LawfulBasis, string> = {
  contract: "To provide the service you signed up for (performance of a contract)",
  legal_obligation: "To meet a legal obligation (e.g. tax law)",
  legitimate_interest: "Our legitimate interest in running and securing the service",
  consent: "Your consent, which you can withdraw at any time",
  vital_interest: "To protect your safety (vital interest)",
}

export type DataSubject = "advertiser" | "driver" | "visitor"

export type DataCategory = {
  id: string
  title: string
  /** Who this data is about. */
  subjects: readonly DataSubject[]
  /** Plain-language description of what the data actually is. */
  what: string
  why: string
  basis: readonly LawfulBasis[]
  retention: string
}

export const DATA_CATEGORIES: readonly DataCategory[] = [
  {
    id: "account",
    title: "Account and sign-in",
    subjects: ["advertiser", "driver"],
    what: "Your name, email address, phone number (if you add one), username, profile picture, how you sign in (password or Google), and your active sessions — the device, browser and approximate location (city/country, worked out from your IP address) of each signed-in device.",
    why: "To create your account, let you sign in securely, and show you where you are signed in so you can sign out other devices.",
    basis: ["contract", "legitimate_interest"],
    retention: "Until you delete your account.",
  },
  {
    id: "organization",
    title: "Organization and team",
    subjects: ["advertiser"],
    what: "Your company's name, billing email and KRA PIN; who is on the team and what role each person has; invitations you sent (the invitee's email and role); and requests for admin access with the reason given.",
    why: "To let a business share one advertiser account safely, with the right people able to do the right things.",
    basis: ["contract"],
    retention: "Until the organization is deleted. Your own membership is removed when you leave or delete your account.",
  },
  {
    id: "campaigns",
    title: "Campaigns and creatives",
    subjects: ["advertiser"],
    what: "Campaign names, goals, markets and routes, dates, budgets, the contact person for each campaign, the ads (creatives) you upload, your media library, and delivery results such as plays, hours on the road and estimated reach. Also new artwork you send for a running campaign, links you make to share a report, who in your team gets reports by email, and the score and comment you give when a campaign ends.",
    why: "To review, schedule and run your campaigns, and to report back on how they performed.",
    basis: ["contract"],
    retention: `For as long as the organization exists. Campaigns that were billed are kept with the billing records below. If we made a booking for you over the phone or by email and it was never paid for, your contact details and artwork on it are deleted after ${RETENTION.unpaidBookingDays} days without activity. When you delete your account, the feedback you gave stays with the campaign without your name, and you are taken off the list of people who get reports.`,
  },
  {
    id: "billing",
    title: "Billing and payments",
    subjects: ["advertiser"],
    what: "Wallet top-ups and spend, payment references from Paystack, quotes, invoices and refunds. Card and M-Pesa PIN details are entered with Paystack and never reach Admobi.",
    why: "To take payment, issue tax invoices and keep accurate books.",
    basis: ["contract", "legal_obligation"],
    retention: `${RETENTION.financialRecordYears} years after the transaction, as Kenyan tax law requires — even if you delete your account.`,
  },
  {
    id: "activity",
    title: "Activity log",
    subjects: ["advertiser", "driver"],
    what: "A record of important actions in your account — for example who created, submitted or changed a campaign, who invited or removed a teammate, and when.",
    why: "So your team can see who did what, and so we can investigate security problems or disputes.",
    basis: ["legitimate_interest"],
    retention: "For as long as the organization or account exists.",
  },
  {
    id: "driver_application",
    title: "Driver application and identity",
    subjects: ["driver"],
    what: "Your full name, phone number, city, National ID number and KRA PIN, plus the documents you upload: a photo of your National ID, a profile photo, your KRA PIN certificate and proof of your payout account. Documents are kept in private storage with no public link.",
    why: "To confirm who you are before you carry ads, to meet tax rules when we pay you, and to prevent fraud.",
    basis: ["contract", "legal_obligation"],
    retention: `While your driver account is active. Deleted when you delete your account — except your name and KRA PIN, which stay with any payout records we must keep for tax. Documents on an application that was never finished, or was rejected, are deleted after ${RETENTION.abandonedDriverApplicationMonths} months without activity.`,
  },
  {
    id: "driver_payouts",
    title: "Driver payout details and payouts",
    subjects: ["driver"],
    what: "Your M-Pesa number or bank name and account number, and the history of payouts we have sent you (amount, month, status, reference).",
    why: "To pay you for the campaigns you carry.",
    basis: ["contract", "legal_obligation"],
    retention: `Payout details are deleted with your account. Payout records are kept for ${RETENTION.financialRecordYears} years as tax records.`,
  },
  {
    id: "safety",
    title: "Safety incidents (SOS)",
    subjects: ["driver"],
    what: "When you raise an SOS: the type of incident, your description, any photos you add, your GPS location when you raised it and updated locations while the incident is open, and the messages between you and our team. If you phone us instead, our team writes down your name, phone number, where you say you are and what happened. We do not track your location at any other time.",
    why: "To get help to you quickly and to support insurance or legal claims afterwards.",
    basis: ["vital_interest", "legitimate_interest"],
    retention: `Photos, locations and your phone number on the incident, and your name if you phoned without having an account, are deleted ${RETENTION.closedSafetyIncidentMonths} months after it is closed — even if you delete your account sooner, because they may be needed for insurance or legal claims. The written record of what happened is kept.`,
  },
  {
    id: "support",
    title: "Support conversations",
    subjects: ["advertiser", "driver", "visitor"],
    what: "Your name, email, phone number (if given), the subject and category of your request, and the messages you and our team exchange.",
    why: "To answer your questions and fix problems.",
    basis: ["legitimate_interest", "contract"],
    retention: "Drivers: deleted when you delete your account. Advertisers: conversations about your organization stay with it after you leave; ask us to delete them. Either way, deleted on request.",
  },
  {
    id: "notifications",
    title: "Notifications and devices",
    subjects: ["advertiser", "driver"],
    what: "The messages we send you in the app, a record of the emails and phone alerts we sent you, which of them you turned off, which announcements reached you, the filters you save, and a push-notification token for each phone you sign in on (an identifier from Apple or Google, not your phone number).",
    why: "To tell you when something needs your attention, such as a campaign being approved.",
    basis: ["contract"],
    retention: `Deleted when you delete your account. We keep that a message was sent, without who it was sent to. If we emailed you about a booking and you have no account, the record holds a scrambled copy of your address (a hash), removed after ${RETENTION.messageAddressDays} days, or after the campaign ends if that is later. A phone's token is also removed once it stops working, for example after you uninstall the app.`,
  },
  {
    id: "account_controls",
    title: "Restrictions and warnings",
    subjects: ["advertiser", "driver"],
    what: "If we ban or suspend an account or hold its payouts: when, why, and the message we sent. Warnings we sent you, and notes our team writes about an account. When we ban someone we also keep a scrambled copy (a hash) of their email address and phone number.",
    why: "To keep the service safe and fair, to answer you if you think we got it wrong, and to notice when a banned person signs up again.",
    basis: ["legitimate_interest"],
    retention: "Notes, warnings and ended restrictions are deleted when you delete your account. A ban that still stands is kept, with its reason and the scrambled email and phone, or deleting the account would be a way round it. Any other restriction that still applies is kept until it ends, without the reason or our message. The scrambled copies are deleted once a ban is lifted.",
  },
  {
    id: "enquiries",
    title: "Website enquiries",
    subjects: ["visitor"],
    what: "Details you type into forms on admobihq.com — campaign enquiries, driver and fleet sign-ups, the waitlist and media-kit requests: usually your name, email, phone, company and a short message.",
    why: "To reply to you and, if you asked, to start working together.",
    basis: ["legitimate_interest", "consent"],
    retention: "Until the enquiry is closed, or until you ask us to delete it.",
  },
  {
    id: "analytics",
    title: "Analytics and diagnostics",
    subjects: ["advertiser", "driver", "visitor"],
    what: "Pages visited, clicks and scrolls (Google Analytics and Microsoft Clarity, only on admobihq.com and only if you accept cookies), cookie-free visit counts (Vercel Web Analytics), and error reports when something breaks in the apps (Sentry — browser, device type and what went wrong). Your IP address is also briefly used to rate-limit requests and block abuse.",
    why: "To understand how the site is used, fix bugs, and keep the service available and secure.",
    basis: ["consent", "legitimate_interest"],
    retention: "Kept by each provider under its own retention settings, typically from 30 days to 14 months. Rate-limit records expire within minutes.",
  },
]

export type DataProcessor = {
  name: string
  purpose: string
  /** Where the data is stored. Everything outside Kenya is a cross-border transfer (DPA 2019 s.48). */
  location: string
}

export const DATA_PROCESSORS: readonly DataProcessor[] = [
  { name: "Neon (on Amazon Web Services)", purpose: "Main database", location: "United States (us-east-1)" },
  { name: "Vercel", purpose: "Hosting the apps and API, cookie-free analytics, public announcement images", location: "United States" },
  { name: "Clerk", purpose: "Accounts and sign-in", location: "United States" },
  { name: "Cloudinary", purpose: "Private storage for driver documents, SOS photos and ad creatives", location: "United States" },
  { name: "Paystack", purpose: "Advertiser payments and driver payouts (including M-Pesa)", location: "Kenya and Nigeria" },
  { name: "Resend", purpose: "Sending email", location: "United States" },
  { name: "Expo", purpose: "Delivering push notifications to the mobile apps", location: "United States" },
  { name: "Upstash", purpose: "Short-lived rate-limit counters", location: "United States" },
  { name: "Sentry", purpose: "Error reports", location: "Germany (EU)" },
  { name: "Cloudflare Turnstile", purpose: "Bot protection on public forms", location: "Global network" },
  { name: "Google Analytics", purpose: "Website traffic (only with your consent)", location: "United States" },
  { name: "Microsoft Clarity", purpose: "Website clicks and scrolling (only with your consent)", location: "United States" },
]

/** Data-subject rights under DPA 2019 s.26 and how to use each one at Admobi. */
export const DATA_RIGHTS: readonly { right: string; how: string }[] = [
  { right: "Be informed", how: "This policy, and the \"How we process your data\" section of your data export." },
  { right: "Access your data", how: "Settings → Your data → Download. You choose which sections to include." },
  { right: "Correct your data", how: "Edit your profile in Settings, or ask us through Help & contact." },
  { right: "Delete your data", how: "Delete your account in Settings (Profile & sign-in for advertisers, Your data for drivers), or Help & contact → Request data deletion." },
  { right: "Object to or restrict processing", how: "Ask us through Help & contact, or email us. Turn off optional cookies with the cookie banner." },
  { right: "Data portability", how: "Ask us through Help & contact and we will send a machine-readable copy." },
  { right: "Withdraw consent", how: "Change your cookie choice, turn off notifications, or ask us — it doesn't affect anything done before." },
  { right: "Complain to the regulator", how: `${ODPC.name} — ${ODPC.website}` },
]

// ---------------------------------------------------------------------------
// Personal data export — the sections a user can toggle on Settings → Your data
// ---------------------------------------------------------------------------

export const CUSTOMER_EXPORT_SECTIONS = [
  "account",
  "organization",
  "team",
  "campaigns",
  "billing",
  "activity",
  "support",
  "notifications",
  "processing",
] as const
export type CustomerExportSection = (typeof CUSTOMER_EXPORT_SECTIONS)[number]

export const DRIVER_EXPORT_SECTIONS = [
  "account",
  "application",
  "documents",
  "payouts",
  "safety",
  "support",
  "notifications",
  "processing",
] as const
export type DriverExportSection = (typeof DRIVER_EXPORT_SECTIONS)[number]

/** One past personal-data download, newest first in `GET /v1/{customer,driver}/privacy/exports`. */
export type DataExportHistoryItem = {
  id: number
  /** ISO timestamp of the download. */
  at: string
  /** Email of the account that downloaded it; null on early rows that didn't record one. */
  by: string | null
  /** Section titles that went into the PDF. */
  sections: string[]
}

export type ExportSectionInfo = {
  label: string
  description: string
  /** Advertiser permission the section needs, mirroring the route that shows the same data. */
  permission?: "reports:read" | "billing:read" | "activity:read"
}

export const CUSTOMER_EXPORT_SECTION_INFO: Record<CustomerExportSection, ExportSectionInfo> = {
  account: { label: "Profile and sign-in", description: "Name, email, sign-in methods, devices, and any restrictions or warnings" },
  organization: { label: "Organization", description: "Company details and your role" },
  team: { label: "Invitations and requests", description: "People you invited, admin requests, report links and saved views" },
  campaigns: { label: "Campaigns", description: "Every campaign, its dates, budget and status, and artwork you sent", permission: "reports:read" },
  billing: { label: "Billing", description: "Payments, invoices and wallet history", permission: "billing:read" },
  activity: { label: "Activity log", description: "Who did what in your account", permission: "activity:read" },
  support: { label: "Support requests", description: "Your requests and the replies, and campaign feedback" },
  notifications: { label: "Notifications and devices", description: "Messages we sent, your choices, and phones with push enabled" },
  processing: { label: "How we process your data", description: "Why we hold it, how long, and who helps us" },
}

export const DRIVER_EXPORT_SECTION_INFO: Record<DriverExportSection, ExportSectionInfo> = {
  account: { label: "Profile and sign-in", description: "Name, email, sign-in methods, devices, and any restrictions or warnings" },
  application: { label: "Driver application", description: "Your details, ID number, KRA PIN and review status" },
  documents: { label: "Uploaded documents", description: "Which documents we hold (names and dates, not the files)" },
  payouts: { label: "Payouts", description: "Payout details and every payout we sent" },
  safety: { label: "Safety incidents", description: "SOS reports, locations and messages" },
  support: { label: "Support requests", description: "Your requests and the replies" },
  notifications: { label: "Notifications and devices", description: "Messages we sent, your choices, and phones with push enabled" },
  processing: { label: "How we process your data", description: "Why we hold it, how long, and who helps us" },
}

/**
 * Parses `?sections=a,b,c` against an allowlist. Unknown names are dropped; an
 * empty or missing list means every section.
 */
export function parseExportSections<T extends string>(
  raw: string | null | undefined,
  allowed: readonly T[],
): T[] {
  const requested = (raw ?? "")
    .split(",")
    .map((s) => s.trim())
    .filter((s): s is T => (allowed as readonly string[]).includes(s))
  return requested.length > 0 ? allowed.filter((s) => requested.includes(s)) : [...allowed]
}

/** The processing-notice categories that apply to one kind of user. */
export function dataCategoriesFor(subject: DataSubject): DataCategory[] {
  return DATA_CATEGORIES.filter((c) => c.subjects.includes(subject))
}
