import type { AccountSubject } from "@workspace/ops-contracts"

import { afterResponse } from "@/lib/notifications/account-notices"
import type { Notice } from "@/lib/notifications/send-once"

type Message = Pick<Notice, "kind" | "subject" | "audience" | "orgId"> & { clerkUserId: string; title: string; body: string; href?: string }

/** Inbox, push and email, once each. What they are about is already saved. */
function send(messages: () => Promise<Message[]>): void {
  afterResponse(async () => {
    const [{ sendNotices }, { renderTemplate }, { getSupportEmail }, { MoneyUpdate }] = await Promise.all([
      import("@/lib/notifications/send-once"),
      import("@/lib/email/render-template"),
      import("@/lib/email/config"),
      import("@/lib/email/templates/MoneyUpdate"),
    ])
    await sendNotices(
      (await messages()).map(({ title, body, href, ...notice }) => ({
        ...notice,
        inbox: { title, body, href },
        push: { title, body, href },
        email: { replyTo: getSupportEmail(), build: async () => ({ subject: title, html: await renderTemplate(MoneyUpdate, { title, body }) }) },
      })),
    )
  })
}

/** A warning, as ops wrote it. An organization's goes to everyone who manages it. */
export function sendWarning(subject: AccountSubject, id: string, note: { id: number; body: string }): void {
  send(async () => {
    const { listOrgMemberIdsWithPermission } = await import("@/lib/advertiser/advertiser-notify")
    const people = subject === "org" ? await listOrgMemberIdsWithPermission(Number(id), "org:manage") : [id]
    return people.map((clerkUserId) => ({
      kind: "account_warning",
      subject: `note:${note.id}`,
      audience: subject === "driver" ? "driver" : "customer",
      ...(subject === "org" ? { orgId: Number(id) } : {}),
      clerkUserId,
      title: "A warning about your Admobi account",
      body: note.body,
    }))
  })
}

type Member = { id: number; org_id: number; clerk_user_id: string; updated_at: Date }
const team = { audience: "customer" as const, href: "/settings/team" }

export function sendMemberRestored(member: Member, orgName: string, roleName: string): void {
  send(async () => [
    {
      ...team,
      kind: "role_changed",
      subject: `restored:${member.id}:${member.updated_at.toISOString()}`,
      orgId: member.org_id,
      clerkUserId: member.clerk_user_id,
      title: `You're back in ${orgName}`,
      body: `Admobi put you back in ${orgName}. Your role is ${roleName}.`,
    },
  ])
}

/** Our own words, not notifyOwnershipTransferred's: the former owner didn't do this, we did. */
export function sendOwnershipMoved(orgName: string, next: Member & { name: string }, former: (Member & { roleName: string | null })[]): void {
  const notice = { ...team, kind: "ownership_transferred" as const, subject: `ops:${next.id}:${next.updated_at.toISOString()}`, orgId: next.org_id }
  send(async () => [
    {
      ...notice,
      clerkUserId: next.clerk_user_id,
      title: `You're now the owner of ${orgName}`,
      body: `Admobi made you the owner of ${orgName}. You can now manage its team, billing and settings.`,
    },
    ...former.map((member) => ({
      ...notice,
      clerkUserId: member.clerk_user_id,
      title: `You no longer own ${orgName}`,
      body: `Admobi moved the ownership of ${orgName} to ${next.name}.${member.roleName ? ` Your role is now ${member.roleName}.` : ""} If you think this is a mistake, contact support.`,
    })),
  ])
}
