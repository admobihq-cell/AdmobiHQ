import { NextResponse } from "next/server"

import { supportCaseCreateSchema } from "@workspace/ops-contracts"

import { auditPublic } from "@/lib/audit"
import { jsonError, parseJsonBody } from "@/lib/api-utils"
import { getCustomerAccess } from "@/lib/customer/customer-auth"
import { AdminAlert } from "@/lib/email/templates/AdminAlert"
import { SupportCaseConfirmation } from "@/lib/email/templates/SupportCaseConfirmation"
import { renderTemplate } from "@/lib/email/render-template"
import { sendAdminEmail, sendEmail } from "@/lib/email/send-email"
import { finishAfterResponse } from "@/lib/finish-after-response"
import { notifyOpsStaffAlert } from "@/lib/push/ops-alerts"
import { prisma } from "@/lib/prisma"
import { liveChannel, publishLive } from "@/lib/realtime"
import { checkRateLimit, underRecipientEmailCap } from "@/lib/rate-limit"
import { getBearerToken, resolveSupportAuthor, resolveSupportAuthorFromBearer, toPublicCase, verifiedCallerId } from "@/lib/support/support"
import { listSupportLinks } from "@/lib/support/related"
import { generateAccessToken, hashAccessToken } from "@/lib/support/support-token"
import { verifyTurnstile } from "@/lib/turnstile"

export async function POST(req: Request) {
  const limited = await checkRateLimit(req, "support-create", { limit: 5, windowSeconds: 60, identifier: await verifiedCallerId(req) })
  if (limited) return limited

  // The mobile apps can't run Turnstile, so an unverified case is still
  // created (they show it in-app) — it just gets no confirmation email, which
  // is what makes this route worth abusing.
  const verified = await verifyTurnstile(req)

  const parsed = await parseJsonBody(req, supportCaseCreateSchema)
  if ("error" in parsed) return parsed.error

  const data = parsed.data
  const accessToken = generateAccessToken()
  const { customerId, driverClerkUserId, orgId } = await resolveSupportAuthor(data.channel)

  // A tagged record is looked up in the caller's own list; ids from the client are never trusted.
  let related: { type: string; id: number; label: string } | undefined
  if (data.related) {
    const access = data.channel.startsWith("customer-") ? await getCustomerAccess() : null
    const links = access?.status === "authorized" ? await listSupportLinks(access, data.category) : []
    related = links.find((l) => l.type === data.related!.type && l.id === data.related!.id)
    if (!related) return jsonError("That record isn't available to tag on this request", 400)
  }

  try {
    const supportCase = await prisma.supportCase.create({
      data: {
        contact_name: data.contact_name,
        contact_email: data.contact_email,
        contact_phone: data.contact_phone ?? null,
        anonymous_device_id: data.anonymous_device_id ?? null,
        customer_id: customerId,
        driver_clerk_user_id: driverClerkUserId,
        org_id: orgId,
        access_token_hash: hashAccessToken(accessToken),
        channel: data.channel,
        category: data.category,
        related_type: related?.type,
        related_id: related?.id,
        related_label: related?.label,
        subject: data.subject,
        messages: {
          create: {
            author_type: "customer",
            author_email: data.contact_email,
            body: data.message,
          },
        },
      },
    })
    await publishLive([liveChannel.ops], { topic: "support", id: supportCase.id })

    finishAfterResponse(notifyOpsStaffAlert({
      type: "support",
      entityId: supportCase.id,
      submitterName: data.contact_name,
    }))

    await auditPublic({
      app: data.channel,
      actor_email: data.contact_email,
      action: "create",
      entity_type: "support_case",
      entity_id: supportCase.id,
      summary: `Opened support case #${supportCase.id} (${data.subject})`,
    })

    try {
      const confirmationHtml = await renderTemplate(SupportCaseConfirmation, {
        name: data.contact_name,
        caseId: supportCase.id,
        subject: data.subject,
      })
      const adminHtml = await renderTemplate(AdminAlert, {
        type: "support",
        submitterName: data.contact_name,
        submitterEmail: data.contact_email,
        submitterPhone: data.contact_phone,
        additionalInfo: related ? `About: ${related.label}\n\n${data.message}` : data.message,
      })

      if (verified && (await underRecipientEmailCap(req, data.contact_email))) {
        await sendEmail(
          data.contact_email,
          `We've received your request — case #${supportCase.id}`,
          confirmationHtml,
        ).catch((error) => console.error("[support] Confirmation email failed:", error))
      }
      await sendAdminEmail(`New support case #${supportCase.id}: ${data.subject}`, adminHtml, "support")
    } catch (emailError) {
      console.error("[support] Failed to queue emails:", emailError)
    }

    return NextResponse.json(
      {
        success: true,
        data: {
          ...toPublicCase(supportCase),
          accessToken,
        },
      },
      { status: 201 },
    )
  } catch (error) {
    console.error("[support] Failed to create case:", error)
    return jsonError("Failed to create support case", 500)
  }
}

/**
 * "My cases" for a signed-in caller, listed by account. Every app puts support
 * behind sign-in, so there is no anonymous list (#169): the old email-level
 * identity token went to whoever first opened a case for an email, without
 * proving they owned it. Builds that still send `?email=` get an empty list,
 * not an error, so their support screen keeps working.
 */
export async function GET(req: Request) {
  const limited = await checkRateLimit(req, "support-list", { limit: 20, windowSeconds: 60, identifier: await verifiedCallerId(req) })
  if (limited) return limited

  const token = getBearerToken(req)
  if (!token) return jsonError("Unauthorized", 401)

  if (new URL(req.url).searchParams.has("email")) return NextResponse.json({ items: [] })

  const { authenticated, customerId, driverClerkUserId, orgId, canReadAllOrgSupport } =
    await resolveSupportAuthorFromBearer(token)
  if (!authenticated) return jsonError("Unauthorized", 401)
  // A teammate who never opened a case themselves has no customer row, but may still read the org's.
  const readable = [
    ...(customerId ? [{ customer_id: customerId }] : []),
    ...(canReadAllOrgSupport && orgId != null ? [{ org_id: orgId }] : []),
  ]
  if (!driverClerkUserId && readable.length === 0) return NextResponse.json({ items: [] })

  const cases = await prisma.supportCase.findMany({
    where: driverClerkUserId
      ? { driver_clerk_user_id: driverClerkUserId }
      : { OR: readable },
    orderBy: { created_at: "desc" },
    take: 50,
  })
  return NextResponse.json({ items: cases.map(toPublicCase) })
}
