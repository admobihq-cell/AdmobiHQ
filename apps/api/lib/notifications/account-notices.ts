import { after } from "next/server"

import type { NotificationAudience } from "@workspace/ops-contracts"

import type { Notice } from "@/lib/notifications/send-once"

/**
 * Starts once the response has gone, and never throws: these messages must not slow down or break the request behind
 * them. (`finishAfterResponse` takes work that has already started, which would compete for the one database connection.)
 * The sending code is imported when it runs, to keep it out of every sign-in.
 */
export function afterResponse(work: () => Promise<unknown>): void {
  const run = async () => {
    try {
      await work()
    } catch (error) {
      console.error("[account-notices] Couldn't send:", error)
    }
  }
  try {
    after(run)
  } catch {
    // No request scope (tests, scripts).
    void run()
  }
}

/** Once per person, ever: the key holds only their user id, so a new organization later doesn't repeat it. */
export function sendWelcome(audience: NotificationAudience, clerkUserId: string): void {
  afterResponse(async () => {
    const [{ sendNotices }, { renderTemplate }, { getSupportEmail }, template] = await Promise.all([
      import("@/lib/notifications/send-once"),
      import("@/lib/email/render-template"),
      import("@/lib/email/config"),
      audience === "customer"
        ? import("@/lib/email/templates/AdvertiserWelcome").then((m) => m.AdvertiserWelcome)
        : import("@/lib/email/templates/DriverWelcome").then((m) => m.DriverWelcome),
    ])
    await sendNotices([
      {
        kind: audience === "customer" ? "advertiser_welcome" : "driver_welcome",
        subject: "account",
        audience,
        clerkUserId,
        email: {
          replyTo: getSupportEmail(),
          build: async ({ firstName }) => ({ subject: "Welcome to Admobi", html: await renderTemplate(template, { name: firstName || "there" }) }),
        },
      },
    ])
  })
}

type TeamNotice = Pick<Notice, "kind" | "subject"> & { clerkUserId: string; title: string; body: string; emailOnly?: boolean }

function sendTeamNotices(orgId: number, write: (orgName: string) => TeamNotice[] | Promise<TeamNotice[]>): void {
  afterResponse(async () => {
    const [{ sendNotices }, { renderTemplate }, { getSupportEmail }, { MoneyUpdate }, { prisma }] = await Promise.all([
      import("@/lib/notifications/send-once"),
      import("@/lib/email/render-template"),
      import("@/lib/email/config"),
      import("@/lib/email/templates/MoneyUpdate"),
      import("@/lib/prisma"),
    ])
    const org = await prisma.advertiserOrg.findUnique({ where: { id: orgId }, select: { name: true } })
    const notices = await write(org?.name.trim() || "your organization")
    const href = "/settings/team"
    const app = (process.env.NEXT_PUBLIC_APP_URL?.trim() || "https://app.admobihq.com").replace(/\/$/, "")
    await sendNotices(
      notices.map(({ title, body, emailOnly, ...notice }) => ({
        ...notice,
        audience: "customer" as const,
        orgId,
        ...(emailOnly ? {} : { inbox: { title, body, href }, push: { title, body, href } }),
        email: {
          replyTo: getSupportEmail(),
          build: async () => ({
            subject: title,
            html: await renderTemplate(MoneyUpdate, { title, body, cta: emailOnly ? undefined : { label: "Open your team", href: `${app}${href}` } }),
          }),
        },
      })),
    )
  })
}

/** The membership as it was read before the change. `updated_at` makes each change its own message, and a double click one. */
type MemberBefore = { id: number; org_id: number; clerk_user_id: string; updated_at: Date }

/** Call with role names ("Owner" for an owner). Says nothing when the name is the same. */
export function notifyRoleChanged(member: MemberBefore, from: string, to: string): void {
  if (from === to) return
  sendTeamNotices(member.org_id, (orgName) => [
    {
      kind: "role_changed",
      subject: `member:${member.id}:${member.updated_at.toISOString()}:${to}`,
      clerkUserId: member.clerk_user_id,
      title: "Your role changed",
      body: `Your role in ${orgName} changed from ${from} to ${to}.`,
    },
  ])
}

/** Email only: a removed person can't open the inbox. */
export function notifyMemberRemoved(member: MemberBefore): void {
  sendTeamNotices(member.org_id, (orgName) => [
    {
      kind: "member_removed",
      subject: `member:${member.id}:${member.updated_at.toISOString()}`,
      clerkUserId: member.clerk_user_id,
      title: `You were removed from ${orgName}`,
      body: `You no longer have access to the campaigns, reports and billing of ${orgName} on Admobi. If you think this is a mistake, ask its owner to invite you again.`,
      emailOnly: true,
    },
  ])
}

/** Tells both people. `formerRole` is what the former owner is now. */
export function notifyOwnershipTransferred(former: MemberBefore, formerRole: string | null, next: MemberBefore): void {
  sendTeamNotices(former.org_id, async (orgName) => {
    const { resolveInviterLabel } = await import("@/lib/advertiser/advertiser-org")
    const [formerName, nextName] = await Promise.all([resolveInviterLabel(former.clerk_user_id), resolveInviterLabel(next.clerk_user_id)])
    const notice = { kind: "ownership_transferred" as const, subject: `org:${former.org_id}:${former.updated_at.toISOString()}:${next.id}` }
    return [
      {
        ...notice,
        clerkUserId: next.clerk_user_id,
        title: `You're now an owner of ${orgName}`,
        body: `${formerName} made you an owner of ${orgName}. You can now manage its team, billing and settings.`,
      },
      {
        ...notice,
        clerkUserId: former.clerk_user_id,
        title: "You transferred ownership",
        body: `You made ${nextName} an owner of ${orgName}.${formerRole ? ` Your role is now ${formerRole}.` : ""}`,
      },
    ]
  })
}
