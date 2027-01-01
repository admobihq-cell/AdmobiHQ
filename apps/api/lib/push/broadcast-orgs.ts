import { OUTREACH_CHANNELS, type OrgBroadcastCreateInput, type OrgBroadcastPreview, type OutreachChannel, type OutreachMemberScope } from "@workspace/ops-contracts"

import { restrictedUserIds } from "@/lib/access/restrictions"
import { getSupportEmail } from "@/lib/email/config"
import { renderTemplate } from "@/lib/email/render-template"
import { sendEmailBatch } from "@/lib/email/send-email"
import { OutreachMessage } from "@/lib/email/templates/OutreachMessage"
import { canUnsubscribe, unsubscribeHeaders, unsubscribePageUrl, unsubscribeToken } from "@/lib/notifications/unsubscribe"
import { optedIn } from "@/lib/notifications/wants"
import { prisma } from "@/lib/prisma"
import type { BroadcastSender } from "@/lib/push/broadcast-announcement"
import { renderAnnouncementTemplate } from "@/lib/push/announcement-template"
import { resolveCustomerContacts } from "@/lib/push/customer-contacts"
import { sendExpoPushMessages } from "@/lib/push/expo-push"
import { resolveOrgRecipients } from "@/lib/push/org-recipients"
import { recordPushTickets } from "@/lib/push/receipts"

/**
 * Who these channels reach. Banned and suspended people are left out. Someone who turned product news off still gets
 * the inbox note that in-app and push sends leave, so only an email-only send leaves them out.
 */
async function reachable(orgIds: number[], scope: OutreachMemberScope, channels: readonly OutreachChannel[]) {
  const [members, restricted] = await Promise.all([resolveOrgRecipients(orgIds, scope), restrictedUserIds("customer")])
  const recipients = members.filter((r) => !restricted.has(r.clerkUserId))
  const ids = recipients.map((r) => r.clerkUserId)
  const wanting = async (channel: "push" | "email") => (channels.includes(channel) ? optedIn("customer", ids, "product_news", channel) : new Set<string>())
  const [wantsPush, wantsEmail] = await Promise.all([wanting("push"), wanting("email")])
  const emailOnly = channels.every((channel) => channel === "email")
  return { recipients: emailOnly ? recipients.filter((r) => wantsEmail.has(r.clerkUserId)) : recipients, wantsPush, wantsEmail }
}

/** Who an org send would reach, without sending anything. */
export async function previewOrgBroadcast(
  orgIds: number[],
  scope: OutreachMemberScope,
  channels: readonly OutreachChannel[] = OUTREACH_CHANNELS,
): Promise<OrgBroadcastPreview> {
  const { recipients } = await reachable(orgIds, scope, channels)
  return { people: recipients.length, organizations: new Set(recipients.map((r) => r.orgId)).size }
}

/**
 * Messages the chosen organizations' owners/admins (or everyone) by in-app notice, push and
 * email. Separate from `broadcastAnnouncement` on purpose: that one targets whole apps and
 * is also called by ops-mobile and the OTA release notice. Org sends store `target_apps = []`
 * and `audience = "orgs"`, which keeps them out of the public feed, and never touch anonymous
 * push tokens.
 */
export async function broadcastToOrgs(input: OrgBroadcastCreateInput & { image_alt?: string | null }, sender: BroadcastSender) {
  const useInApp = input.channels.includes("in_app")
  const usePush = input.channels.includes("push")
  const useEmail = input.channels.includes("email")

  const picture = { image_url: input.image_url ?? null, image_alt: input.image_alt ?? null }

  const { recipients, wantsPush, wantsEmail } = await reachable(input.org_ids, input.member_scope, input.channels)
  const recipientIds = recipients.map((r) => r.clerkUserId)

  const [orgs, contacts] = await Promise.all([
    prisma.advertiserOrg.findMany({ where: { id: { in: input.org_ids } }, select: { id: true, name: true } }),
    recipients.length > 0 ? resolveCustomerContacts(recipientIds) : Promise.resolve(new Map()),
  ])
  const orgNames = new Map(orgs.map((o) => [o.id, o.name.trim()]))

  const broadcast = await prisma.announcementBroadcast.create({
    data: {
      title: input.title,
      body: input.body,
      category: input.category,
      ...picture,
      sent_by_clerk_id: sender.clerkUserId,
      sent_by_email: sender.email,
      target_apps: [],
      audience: "orgs",
      org_ids: input.org_ids,
      member_scope: input.member_scope,
      channels: input.channels,
      template_id: input.template_id ?? null,
      email_subject: useEmail ? (input.email_subject ?? null) : null,
      email_body: useEmail ? (input.email_body ?? null) : null,
      target_count: recipients.length,
      status: recipients.length === 0 ? "sent" : "sending",
    },
  })
  if (recipients.length === 0) return broadcast

  const tokenRows = usePush
    ? await prisma.customerPushToken.findMany({
        where: { clerk_user_id: { in: [...wantsPush] } },
        select: { clerk_user_id: true, expo_push_token: true },
      })
    : []
  const tokensByUser = new Map<string, string[]>()
  for (const row of tokenRows) {
    const list = tokensByUser.get(row.clerk_user_id!) ?? []
    list.push(row.expo_push_token)
    tokensByUser.set(row.clerk_user_id!, list)
  }

  const deliveryRows: {
    broadcast_id: number
    clerk_user_id: string
    app: string
    title: string
    body: string
    image_url: string | null
    image_alt: string | null
    category: string
  }[] = []
  const pushPayloads: { to: string; title: string; body: string }[] = []
  const emailJobs: { to: string; subject: string; orgName: string; body: string; clerkUserId: string }[] = []

  for (const recipient of recipients) {
    const contact = contacts.get(recipient.clerkUserId)
    const orgName = orgNames.get(recipient.orgId) ?? ""
    const vars = { firstName: contact?.firstName, orgName }
    const title = renderAnnouncementTemplate(input.title, vars)
    const body = renderAnnouncementTemplate(input.body, vars)

    const base = { broadcast_id: broadcast.id, clerk_user_id: recipient.clerkUserId, title, body, ...picture, category: input.category }
    // Mobile inbox for in-app and push alike (as the app-wide path does); web only for in-app.
    if (useInApp || usePush) deliveryRows.push({ ...base, app: "customer-mobile" })
    if (useInApp) deliveryRows.push({ ...base, app: "customer-web" })

    for (const token of tokensByUser.get(recipient.clerkUserId) ?? []) {
      pushPayloads.push({ to: token, title, body })
    }

    if (wantsEmail.has(recipient.clerkUserId) && contact?.email && input.email_subject && input.email_body) {
      emailJobs.push({
        to: contact.email,
        subject: renderAnnouncementTemplate(input.email_subject, vars),
        orgName,
        body: renderAnnouncementTemplate(input.email_body, vars),
        clerkUserId: recipient.clerkUserId,
      })
    }
  }

  try {
    if (deliveryRows.length > 0) await prisma.announcementDelivery.createMany({ data: deliveryRows })
  } catch (error) {
    console.error("[outreach] Failed to write delivery rows:", error)
  }

  let queuedPush = 0
  if (pushPayloads.length > 0) {
    try {
      const result = await sendExpoPushMessages(
        pushPayloads.map((p) => ({
          ...p,
          sound: "default" as const,
          channelId: "default",
          color: "#0b6e4f",
          priority: "high" as const,
          data: { type: "announcement", category: input.category },
          ...(picture.image_url ? { richContent: { image: picture.image_url } } : {}),
        })),
      )
      queuedPush = result.outcomes.filter((o) => o.status === "queued").length
      try {
        await recordPushTickets({ audience: "customer", broadcastId: broadcast.id, outcomes: result.outcomes })
      } catch (error) {
        console.error("[outreach] Failed to record push tickets:", error)
      }
      if (result.invalidTokens.length > 0) {
        await prisma.customerPushToken.deleteMany({ where: { expo_push_token: { in: result.invalidTokens } } })
      }
    } catch (error) {
      console.error("[outreach] Failed to send push:", error)
    }
  }

  let emailSent = 0
  let emailFailed = 0
  if (emailJobs.length > 0 && !canUnsubscribe()) {
    console.error(`[outreach] UNSUBSCRIBE_SECRET isn't set: held back ${emailJobs.length} email(s)`)
    emailFailed = emailJobs.length
  } else if (emailJobs.length > 0) {
    try {
      const messages = await Promise.all(
        emailJobs.map(async (job) => {
          const token = unsubscribeToken({ audience: "customer", clerkUserId: job.clerkUserId, type: "product_news" })!
          return {
            to: job.to,
            subject: job.subject,
            html: await renderTemplate(OutreachMessage, {
              orgName: job.orgName,
              body: job.body,
              image: picture.image_url ? { url: picture.image_url, alt: picture.image_alt ?? "" } : undefined,
              unsubscribeUrl: unsubscribePageUrl(token),
            }),
            headers: unsubscribeHeaders(token),
          }
        }),
      )
      ;({ sent: emailSent, failed: emailFailed } = await sendEmailBatch(messages, { replyTo: getSupportEmail() }))
    } catch (error) {
      console.error("[outreach] Failed to send email:", error)
      emailFailed = emailJobs.length
    }
  }

  const attempted = pushPayloads.length > 0 || emailJobs.length > 0
  const anySucceeded = queuedPush > 0 || emailSent > 0 || useInApp
  const status = !attempted ? "sent" : !anySucceeded ? "failed" : queuedPush > 0 ? "sending" : "sent"

  return prisma.announcementBroadcast.update({
    where: { id: broadcast.id },
    data: {
      // Same caveat as the app-wide path: a later push receipt refresh overwrites this with
      // a push-only count.
      delivered_count: useInApp ? recipients.length : 0,
      invalid_count: pushPayloads.length - queuedPush,
      email_sent_count: emailSent,
      email_failed_count: emailFailed,
      status,
    },
  })
}
