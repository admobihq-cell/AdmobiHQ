import { NextResponse } from "next/server"

import { auditPublic } from "@/lib/audit"
import { prisma } from "@/lib/prisma"
import { mediaKitSchema } from "@/lib/validation/lead-schemas"
import { finishAfterResponse } from "@/lib/finish-after-response"
import { notifyOpsStaffAlert } from "@/lib/push/ops-alerts"
import { liveChannel, publishLive } from "@/lib/realtime"
import { checkRateLimit, underRecipientEmailCap } from "@/lib/rate-limit"
import { verifyTurnstile } from "@/lib/turnstile"
import { sendEmail } from "@/lib/email/send-email"
import { renderTemplate } from "@/lib/email/render-template"
import { MediaKitDelivery } from "@/lib/email/templates/MediaKitDelivery"
import { loadCompany } from "@/lib/billing/company"
import { renderMediaKitSpecPdf } from "@/lib/pdf/templates/media-kit-spec-pdf"

export async function POST(req: Request) {
  const limited = await checkRateLimit(req, "media-kit", { limit: 5, windowSeconds: 60 })
  if (limited) return limited

  // This route emails a PDF to whatever address is typed in, so it gets the same bot check as leads.
  if (!(await verifyTurnstile(req))) {
    return NextResponse.json({ error: "We couldn't verify this submission — please refresh the page and try again." }, { status: 403 })
  }

  let body: unknown
  try {
    body = await req.json()
  } catch {
    return NextResponse.json({ error: "Invalid JSON" }, { status: 400 })
  }

  const parsed = mediaKitSchema.safeParse(body)
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Validation failed", issues: parsed.error.flatten() },
      { status: 400 },
    )
  }

  try {
    const data = await prisma.mediaKitRequest.create({
      data: {
        name: parsed.data.name,
        email: parsed.data.email,
        company: parsed.data.company || null,
        role: parsed.data.role || null,
        use_case: parsed.data.useCase || null,
      },
    })

    console.log("[Admobi API media-kit] Saved:", data.email)
    await publishLive([liveChannel.ops], { topic: "submission", type: "media-kit", id: data.id })

    finishAfterResponse(notifyOpsStaffAlert({
      type: "media-kit",
      entityId: data.id,
      submitterName: data.name,
    }))

    await auditPublic({
      app: "web",
      actor_email: data.email,
      action: "create",
      entity_type: "media_kit",
      entity_id: data.id,
      summary: `Created media kit #${data.id} (${data.email})`,
    })

    // The request is saved; a mail or PDF failure must not fail the response.
    try {
      if (await underRecipientEmailCap(req, data.email)) {
        const [html, pdf] = await Promise.all([
          renderTemplate(MediaKitDelivery, { name: data.name }),
          loadCompany().then(renderMediaKitSpecPdf),
        ])
        await sendEmail(data.email, "Your Admobi media kit", html, {
          attachments: [{ filename: "admobi-creative-specs.pdf", content: Buffer.from(pdf).toString("base64") }],
        })
      }
    } catch (emailError) {
      console.error("[Admobi API media-kit] Failed to email the kit:", emailError)
    }

    return NextResponse.json({ success: true, data })
  } catch (error: unknown) {
    console.error("[Admobi API media-kit] Database error:", error)
    return NextResponse.json({ error: "Failed to save media kit request" }, { status: 500 })
  }
}
