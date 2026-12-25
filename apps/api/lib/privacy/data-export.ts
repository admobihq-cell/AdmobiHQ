import type { ClerkClient } from "@clerk/backend"

import {
  DATA_PROCESSORS,
  DATA_RIGHTS,
  LAWFUL_BASIS_LABELS,
  ODPC,
  PRIVACY_CONTACT_EMAIL,
  PRIVACY_POLICY_UPDATED,
  dataCategoriesFor,
  formatLabel,
  type CustomerExportSection,
  type DataSubject,
  type DriverExportSection,
} from "@workspace/ops-contracts"

import { advertiserActivityWhere, toAdvertiserActivityItems } from "@/lib/advertiser/advertiser-activity"
import { customerBillingDocumentWhere } from "@/lib/billing/documents"
import type { ExportField, ExportSection } from "@/lib/pdf/templates/personal-data-export-pdf"
import { prisma } from "@/lib/prisma"
import { toPublicCase, toPublicMessage } from "@/lib/support/support"

/*
 * Builds the sections of the personal data export (DPA 2019 s.26). Rules that
 * keep it from leaking anything the user can't already see in the app:
 * - every query is scoped by the caller's own clerk user id or org id;
 * - support threads go through toPublicCase/toPublicMessage (no internal notes);
 * - activity goes through the advertiser activity allowlist, never raw audit rows;
 * - no ops staff email (reviewed_by_email, assigned_to_email, author_email...);
 * - no Cloudinary public id — documents are listed by type, filename and date.
 */

/** Long histories are capped so one export stays a readable document. */
const ROW_CAP = 500
const ACTIVITY_CAP = 200

function date(value: Date | null | undefined): string {
  if (!value) return ""
  return value.toLocaleDateString("en-KE", { year: "numeric", month: "short", day: "numeric", timeZone: "Africa/Nairobi" })
}

function dateTime(value: Date | null | undefined): string {
  if (!value) return ""
  return value.toLocaleString("en-KE", {
    year: "numeric",
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    timeZone: "Africa/Nairobi",
  })
}

function kes(value: { toString(): string } | number | null | undefined): string {
  if (value == null) return ""
  return `KES ${Number(value).toLocaleString("en-KE", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
}

function capNote(count: number, cap: number): string | undefined {
  return count > cap ? `Showing the most recent ${cap} of ${count}. Ask us for the full list through Help & contact.` : undefined
}

// ---------------------------------------------------------------------------
// Shared sections
// ---------------------------------------------------------------------------

export async function accountSection(clerk: ClerkClient, userId: string): Promise<ExportSection> {
  const user = await clerk.users.getUser(userId)
  const sessions = await clerk.sessions.getSessionList({ userId, limit: 50 }).catch(() => null)

  const fields: ExportField[] = [
    { label: "First name", value: user.firstName ?? "" },
    { label: "Last name", value: user.lastName ?? "" },
    { label: "Username", value: user.username ?? "" },
    { label: "Account created", value: date(new Date(user.createdAt)) },
    { label: "Last sign-in", value: user.lastSignInAt ? dateTime(new Date(user.lastSignInAt)) : "" },
    { label: "Password set", value: user.passwordEnabled ? "Yes" : "No" },
    { label: "Two-step verification", value: user.twoFactorEnabled ? "On" : "Off" },
    { label: "User ID", value: user.id },
  ]

  return {
    title: "Profile and sign-in",
    intro: "Held by our sign-in provider, Clerk, on our behalf.",
    blocks: [
      { kind: "fields", items: fields },
      {
        kind: "table",
        caption: "Email addresses",
        headers: ["Email", "Verified"],
        rows: user.emailAddresses.map((e) => [e.emailAddress, e.verification?.status === "verified" ? "Yes" : "No"]),
      },
      {
        kind: "table",
        caption: "Phone numbers",
        headers: ["Phone", "Verified"],
        rows: user.phoneNumbers.map((p) => [p.phoneNumber, p.verification?.status === "verified" ? "Yes" : "No"]),
      },
      {
        kind: "table",
        caption: "Connected accounts",
        headers: ["Provider", "Email"],
        rows: user.externalAccounts.map((a) => [formatLabel(a.provider.replace(/^oauth_/, "")), a.emailAddress]),
      },
      {
        kind: "table",
        caption: "Sessions",
        headers: ["Status", "Device", "Location", "Last active"],
        rows: (sessions?.data ?? []).map((s) => {
          const activity = s.latestActivity
          const device = [activity?.browserName, activity?.deviceType].filter(Boolean).join(" · ")
          const location = [activity?.city, activity?.country].filter(Boolean).join(", ")
          return [formatLabel(s.status), device, location, dateTime(new Date(s.lastActiveAt))]
        }),
      },
    ],
  }
}

export function processingSection(subject: DataSubject): ExportSection {
  return {
    title: "How we process your data",
    intro: `What each kind of data is, why we hold it, our lawful basis under the Kenya Data Protection Act 2019, and how long we keep it. Policy version ${PRIVACY_POLICY_UPDATED}. The full policy is at admobihq.com/privacy.`,
    blocks: [
      {
        kind: "entries",
        items: dataCategoriesFor(subject).map((c) => ({
          title: c.title,
          lines: [
            { label: "What it is", value: c.what },
            { label: "Why", value: c.why },
            { label: "Lawful basis", value: c.basis.map((b) => LAWFUL_BASIS_LABELS[b]).join("; ") },
            { label: "Kept for", value: c.retention },
          ],
        })),
      },
      {
        kind: "table",
        caption: "Who processes it for us",
        headers: ["Provider", "What for", "Where the data is stored"],
        rows: DATA_PROCESSORS.map((p) => [p.name, p.purpose, p.location]),
      },
      {
        kind: "text",
        text: "Most of these providers store data outside Kenya. We only use providers that process data on our instructions under their data processing terms, and we send them only what they need for the job.",
      },
      {
        kind: "table",
        caption: "Your rights",
        headers: ["Right", "How to use it"],
        rows: DATA_RIGHTS.map((r) => [r.right, r.how]),
      },
      {
        kind: "text",
        text: `Questions: ${PRIVACY_CONTACT_EMAIL}. If you're unhappy with how we handled your data you can complain to the ${ODPC.name} at ${ODPC.website}.`,
      },
    ],
  }
}

async function supportSection(where: { customer?: { clerk_user_id: string }; driver_clerk_user_id?: string }): Promise<ExportSection> {
  const cases = await prisma.supportCase.findMany({
    where,
    orderBy: { created_at: "desc" },
    take: 100,
    include: { messages: { where: { internal_note: false }, orderBy: { created_at: "asc" } } },
  })

  return {
    title: "Support requests",
    blocks: cases.length
      ? cases.flatMap((c) => {
          const pub = toPublicCase(c)
          return [
            {
              kind: "table" as const,
              caption: `#${pub.id} · ${pub.subject} · ${formatLabel(pub.status)} · opened ${date(c.created_at)}`,
              headers: ["From", "Sent", "Message"],
              rows: c.messages.map((m) => {
                const msg = toPublicMessage(m)
                return [msg.author_type === "ops" ? "Admobi" : "You", dateTime(m.created_at), msg.body]
              }),
            },
          ]
        })
      : [{ kind: "text" as const, text: "You haven't contacted support from this account." }],
  }
}

function pushTokenRows(tokens: { platform: string | null; created_at: Date; updated_at: Date }[]): string[][] {
  // The token itself is an opaque Apple/Google identifier; the platform and
  // dates are what tells a person which phone it is.
  return tokens.map((t) => [formatLabel(t.platform ?? "unknown"), date(t.created_at), date(t.updated_at)])
}

// ---------------------------------------------------------------------------
// Advertiser
// ---------------------------------------------------------------------------

export type CustomerExportContext = {
  /** Owner, or holds `billing:read`. */
  canReadBilling: boolean
  userId: string
  orgId: number
  isOwner: boolean
  clerk: ClerkClient
}

export async function buildCustomerSection(
  section: CustomerExportSection,
  ctx: CustomerExportContext,
): Promise<ExportSection> {
  switch (section) {
    case "account":
      return accountSection(ctx.clerk, ctx.userId)

    case "organization": {
      const [org, member] = await Promise.all([
        prisma.advertiserOrg.findUnique({ where: { id: ctx.orgId } }),
        prisma.advertiserMember.findUnique({ where: { clerk_user_id: ctx.userId }, include: { role: true } }),
      ])
      return {
        title: "Organization",
        blocks: [
          {
            kind: "fields",
            items: [
              { label: "Organization", value: org?.name ?? "" },
              // The same rule as toOrgDto: only people who can open Billing see these.
              ...(ctx.canReadBilling
                ? [
                    { label: "Billing email", value: org?.billing_email ?? "" },
                    { label: "KRA PIN", value: org?.tax_pin ?? "" },
                  ]
                : []),
              { label: "Created", value: date(org?.created_at) },
              { label: "Your role", value: member?.is_owner ? "Owner" : (member?.role?.name ?? "") },
              { label: "Member since", value: date(member?.created_at) },
            ],
          },
        ],
      }
    }

    case "team": {
      const [invitations, adminRequests] = await Promise.all([
        prisma.advertiserInvitation.findMany({
          where: { org_id: ctx.orgId, invited_by_clerk_user_id: ctx.userId },
          orderBy: { created_at: "desc" },
          take: ROW_CAP,
        }),
        prisma.advertiserAdminRequest.findMany({
          where: { org_id: ctx.orgId, clerk_user_id: ctx.userId },
          orderBy: { created_at: "desc" },
          take: ROW_CAP,
        }),
      ])
      const roleIds = [...new Set(invitations.map((i) => i.role_id).filter((id): id is number => id != null))]
      const roles = await prisma.advertiserRole.findMany({ where: { id: { in: roleIds } }, select: { id: true, name: true } })
      const roleName = new Map(roles.map((r) => [r.id, r.name]))

      return {
        title: "Invitations and requests",
        blocks: [
          {
            kind: "table",
            caption: "People you invited",
            headers: ["Email", "Role", "Sent", "Outcome"],
            rows: invitations.map((i) => [
              i.email,
              i.role_id != null ? (roleName.get(i.role_id) ?? "") : "",
              date(i.created_at),
              i.accepted_at
                ? `Accepted ${date(i.accepted_at)}`
                : i.declined_at
                  ? `Declined ${date(i.declined_at)}`
                  : i.revoked_at
                    ? `Withdrawn ${date(i.revoked_at)}`
                    : i.expires_at < new Date()
                      ? "Expired"
                      : "Pending",
            ]),
            empty: "You haven't invited anyone.",
          },
          {
            kind: "table",
            caption: "Your requests for admin access",
            headers: ["Requested", "Reason", "Status", "Reply"],
            rows: adminRequests.map((r) => [date(r.created_at), r.reason, formatLabel(r.status), r.review_note ?? ""]),
            empty: "You haven't asked for admin access.",
          },
        ],
      }
    }

    case "campaigns": {
      const where = { org_id: ctx.orgId }
      const [campaigns, total] = await Promise.all([
        prisma.campaign.findMany({ where, orderBy: { created_at: "desc" }, take: ROW_CAP }),
        prisma.campaign.count({ where }),
      ])
      return {
        title: "Campaigns",
        intro: capNote(total, ROW_CAP),
        blocks: [
          {
            kind: "table",
            headers: ["Campaign", "Status", "Market", "Dates", "Budget", "Contact"],
            rows: campaigns.map((c) => [
              c.name,
              formatLabel(c.status),
              c.market ?? "",
              [date(c.starts_on), date(c.ends_on)].filter(Boolean).join(" - "),
              kes(c.budget_kes),
              [c.contact_name, c.contact_email, c.contact_phone].filter(Boolean).join(", "),
            ]),
            empty: "No campaigns yet.",
          },
        ],
      }
    }

    case "billing": {
      const [payments, documents, transactions, txTotal] = await Promise.all([
        prisma.payment.findMany({ where: { org_id: ctx.orgId }, orderBy: { created_at: "desc" }, take: ROW_CAP }),
        prisma.billingDocument.findMany({
          where: customerBillingDocumentWhere(ctx.orgId),
          orderBy: { issue_date: "desc" },
          take: ROW_CAP,
        }),
        prisma.walletTransaction.findMany({ where: { org_id: ctx.orgId }, orderBy: { occurred_at: "desc" }, take: ROW_CAP }),
        prisma.walletTransaction.count({ where: { org_id: ctx.orgId } }),
      ])
      return {
        title: "Billing",
        intro: "Kept for 5 years as Kenyan tax law requires, even after an account is deleted. Card and M-Pesa PIN details never reach Admobi.",
        blocks: [
          {
            kind: "table",
            caption: "Payments",
            headers: ["Reference", "Amount", "Status", "Method", "Paid"],
            rows: payments.map((p) => [p.reference, kes(p.amount_kes), formatLabel(p.status), formatLabel(p.channel ?? ""), dateTime(p.paid_at)]),
            empty: "No payments.",
          },
          {
            kind: "table",
            caption: "Quotes and invoices",
            headers: ["Number", "Type", "Issued", "Total", "Status"],
            rows: documents.map((d) => [d.number, formatLabel(d.kind), date(d.issue_date), kes(d.total_kes), formatLabel(d.status)]),
            empty: "No quotes or invoices.",
          },
          {
            kind: "table",
            caption: capNote(txTotal, ROW_CAP) ? `Wallet history (${capNote(txTotal, ROW_CAP)})` : "Wallet history",
            headers: ["Date", "Type", "Description", "Amount"],
            rows: transactions.map((t) => [date(t.occurred_at), formatLabel(t.kind), t.description, kes(t.amount_kes)]),
            empty: "No wallet activity.",
          },
        ],
      }
    }

    case "activity": {
      const where = advertiserActivityWhere(ctx.orgId)
      const rows = await prisma.auditEvent.findMany({
        where,
        orderBy: [{ created_at: "desc" }, { id: "desc" }],
        take: ACTIVITY_CAP,
        select: { id: true, actor_type: true, actor_user_id: true, action: true, entity_type: true, entity_id: true, created_at: true },
      })
      const items = await toAdvertiserActivityItems(rows, ctx.orgId)
      return {
        title: "Activity log",
        intro: rows.length === ACTIVITY_CAP ? `The most recent ${ACTIVITY_CAP} entries.` : undefined,
        blocks: [
          {
            kind: "table",
            headers: ["When", "Who", "What", "Detail"],
            rows: items.map((i) => [dateTime(new Date(i.createdAt)), i.actorLabel, i.label, i.detail ?? ""]),
            empty: "No activity recorded.",
          },
        ],
      }
    }

    case "support":
      return supportSection({ customer: { clerk_user_id: ctx.userId } })

    case "notifications": {
      const [notifications, announcements, tokens] = await Promise.all([
        prisma.customerNotification.findMany({ where: { clerk_user_id: ctx.userId }, orderBy: { created_at: "desc" }, take: ROW_CAP }),
        prisma.announcementDelivery.findMany({ where: { clerk_user_id: ctx.userId }, orderBy: { created_at: "desc" }, take: ROW_CAP }),
        prisma.customerPushToken.findMany({ where: { clerk_user_id: ctx.userId } }),
      ])
      return {
        title: "Notifications and devices",
        blocks: [
          {
            kind: "table",
            caption: "Phones with push notifications",
            headers: ["Platform", "Registered", "Last updated"],
            rows: pushTokenRows(tokens),
            empty: "No phones registered for push notifications.",
          },
          {
            kind: "table",
            caption: "Notifications",
            headers: ["Sent", "Title", "Message", "Read"],
            rows: notifications.map((n) => [dateTime(n.created_at), n.title, n.body, n.read_at ? "Yes" : "No"]),
            empty: "No notifications.",
          },
          {
            kind: "table",
            caption: "Announcements",
            headers: ["Sent", "Title", "Read"],
            rows: announcements.map((a) => [dateTime(a.created_at), a.title, a.read_at ? "Yes" : "No"]),
            empty: "No announcements.",
          },
        ],
      }
    }

    case "processing":
      return processingSection("advertiser")
  }
}

// ---------------------------------------------------------------------------
// Driver
// ---------------------------------------------------------------------------

const DOCUMENT_LABELS: Record<string, string> = {
  national_id: "National ID",
  profile_photo: "Profile photo",
  kra_pin_certificate: "KRA PIN certificate",
  payout_proof: "Payout proof",
}

export async function buildDriverSection(
  section: DriverExportSection,
  ctx: { userId: string; clerk: ClerkClient },
): Promise<ExportSection> {
  switch (section) {
    case "account":
      return accountSection(ctx.clerk, ctx.userId)

    case "application": {
      const profile = await prisma.driverProfile.findUnique({ where: { clerk_user_id: ctx.userId } })
      return {
        title: "Driver application",
        blocks: profile
          ? [
              {
                kind: "fields",
                items: [
                  { label: "Full name", value: profile.full_name ?? "" },
                  { label: "Phone", value: profile.phone ?? "" },
                  { label: "City", value: profile.city ?? "" },
                  { label: "National ID number", value: profile.national_id_number ?? "" },
                  { label: "KRA PIN", value: profile.kra_pin ?? "" },
                  { label: "Status", value: formatLabel(profile.status) },
                  { label: "Submitted", value: date(profile.submitted_at) },
                  { label: "Reviewed", value: date(profile.reviewed_at) },
                  { label: "Review note", value: profile.rejection_reason ?? "" },
                ],
              },
            ]
          : [{ kind: "text", text: "You haven't started a driver application." }],
      }
    }

    case "documents": {
      const documents = await prisma.driverDocument.findMany({
        where: { profile: { clerk_user_id: ctx.userId } },
        orderBy: { created_at: "asc" },
        select: { type: true, original_filename: true, content_type: true, size_bytes: true, created_at: true },
      })
      return {
        title: "Uploaded documents",
        intro: "The files themselves stay in private storage. You can view them in Settings → Account status, or ask us for copies.",
        blocks: [
          {
            kind: "table",
            headers: ["Document", "File name", "Type", "Size", "Uploaded"],
            rows: documents.map((d) => [
              DOCUMENT_LABELS[d.type] ?? formatLabel(d.type),
              d.original_filename ?? "",
              d.content_type,
              `${Math.max(1, Math.round(d.size_bytes / 1024))} KB`,
              date(d.created_at),
            ]),
            empty: "No documents uploaded.",
          },
        ],
      }
    }

    case "payouts": {
      const profile = await prisma.driverProfile.findUnique({
        where: { clerk_user_id: ctx.userId },
        include: { payouts: { orderBy: { period_month: "desc" }, take: ROW_CAP } },
      })
      return {
        title: "Payouts",
        intro: "Payout records are kept for 5 years as tax records, even after an account is deleted.",
        blocks: profile
          ? [
              {
                kind: "fields",
                items: [
                  { label: "Payout method", value: formatLabel(profile.payout_method ?? "") },
                  { label: "M-Pesa number", value: profile.payout_mpesa_msisdn ?? "" },
                  { label: "Bank", value: profile.payout_bank_name ?? "" },
                  { label: "Account number", value: profile.payout_bank_account ?? "" },
                ],
              },
              {
                kind: "table",
                caption: "Payout history",
                headers: ["Month", "Amount", "Status", "Reference", "Paid"],
                rows: profile.payouts.map((p) => [
                  p.period_month.toLocaleDateString("en-KE", { year: "numeric", month: "long", timeZone: "UTC" }),
                  kes(p.amount_kes),
                  formatLabel(p.status),
                  p.mpesa_ref ?? p.reference ?? "",
                  date(p.paid_at),
                ]),
                empty: "No payouts yet.",
              },
            ]
          : [{ kind: "text", text: "No payout details on record." }],
      }
    }

    case "safety": {
      const incidents = await prisma.safetyIncident.findMany({
        where: { driver_clerk_user_id: ctx.userId },
        orderBy: { created_at: "desc" },
        take: 100,
        include: {
          updates: { where: { internal_note: false }, orderBy: { created_at: "asc" } },
          _count: { select: { photos: true } },
        },
      })
      const coords = (lat: number | null, lng: number | null) =>
        lat != null && lng != null ? `${lat.toFixed(5)}, ${lng.toFixed(5)}` : ""
      return {
        title: "Safety incidents",
        blocks: incidents.length
          ? incidents.flatMap((i) => [
              {
                kind: "fields" as const,
                items: [
                  { label: `Incident #${i.id}`, value: `${formatLabel(i.type)} · ${formatLabel(i.status)}` },
                  { label: "Raised", value: dateTime(i.created_at) },
                  { label: "Location when raised", value: coords(i.reported_lat, i.reported_lng) },
                  { label: "Last location", value: coords(i.last_lat, i.last_lng) },
                  { label: "Description", value: i.description ?? "" },
                  { label: "Photos", value: String(i._count.photos) },
                  { label: "Resolution", value: i.resolution ?? "" },
                ],
              },
              {
                kind: "table" as const,
                headers: ["From", "When", "Message"],
                rows: i.updates.map((u) => [
                  u.author_type === "driver" ? "You" : u.author_type === "ops" ? "Admobi" : "System",
                  dateTime(u.created_at),
                  u.body,
                ]),
                empty: "No messages.",
              },
            ])
          : [{ kind: "text" as const, text: "You haven't raised an SOS." }],
      }
    }

    case "support":
      return supportSection({ driver_clerk_user_id: ctx.userId })

    case "notifications": {
      const [notifications, announcements, tokens] = await Promise.all([
        prisma.driverNotification.findMany({ where: { clerk_user_id: ctx.userId }, orderBy: { created_at: "desc" }, take: ROW_CAP }),
        prisma.announcementDelivery.findMany({ where: { clerk_user_id: ctx.userId }, orderBy: { created_at: "desc" }, take: ROW_CAP }),
        prisma.driverPushToken.findMany({ where: { clerk_user_id: ctx.userId } }),
      ])
      return {
        title: "Notifications and devices",
        blocks: [
          {
            kind: "table",
            caption: "Phones with push notifications",
            headers: ["Platform", "Registered", "Last updated"],
            rows: pushTokenRows(tokens),
            empty: "No phones registered for push notifications.",
          },
          {
            kind: "table",
            caption: "Notifications",
            headers: ["Sent", "Title", "Message", "Read"],
            rows: notifications.map((n) => [dateTime(n.created_at), n.title, n.body, n.read_at ? "Yes" : "No"]),
            empty: "No notifications.",
          },
          {
            kind: "table",
            caption: "Announcements",
            headers: ["Sent", "Title", "Read"],
            rows: announcements.map((a) => [dateTime(a.created_at), a.title, a.read_at ? "Yes" : "No"]),
            empty: "No announcements.",
          },
        ],
      }
    }

    case "processing":
      return processingSection("driver")
  }
}

export { date as formatExportDate }
