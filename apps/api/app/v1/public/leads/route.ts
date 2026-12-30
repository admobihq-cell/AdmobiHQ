import { NextResponse } from "next/server"

import { auditPublic } from "@/lib/audit"
import { prisma } from "@/lib/prisma"
import { leadBodySchema } from "@/lib/validation/lead-schemas"
import { sendAdminEmail, sendEmail } from "@/lib/email/send-email"
import { renderTemplate } from "@/lib/email/render-template"
import { CampaignConfirmation } from "@/lib/email/templates/CampaignConfirmation"
import { FleetPartnerConfirmation } from "@/lib/email/templates/FleetPartnerConfirmation"
import { AdminAlert } from "@/lib/email/templates/AdminAlert"
import { finishAfterResponse } from "@/lib/finish-after-response"
import { notifyOpsStaffAlert } from "@/lib/push/ops-alerts"
import { liveChannel, publishLive } from "@/lib/realtime"
import { checkRateLimit, underRecipientEmailCap } from "@/lib/rate-limit"
import { verifyTurnstile } from "@/lib/turnstile"

// Database: Neon PostgreSQL with Prisma ORM
// Email: Resend with Bull queue for reliability

export async function POST(req: Request) {
  const limited = await checkRateLimit(req, "leads", { limit: 5, windowSeconds: 60 })
  if (limited) return limited

  if (!(await verifyTurnstile(req))) {
    return NextResponse.json({ error: "We couldn't verify this submission — please refresh the page and try again." }, { status: 403 })
  }

  let body: unknown
  try {
    body = await req.json()
  } catch {
    return NextResponse.json({ error: "Invalid JSON" }, { status: 400 })
  }

  const parsed = leadBodySchema.safeParse(body)
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Validation failed", issues: parsed.error.flatten() },
      { status: 400 },
    )
  }

  try {
    if (parsed.data.audience === 'campaign') {
      const data = await prisma.lead.create({
        data: {
          contact_name: parsed.data.name,
          email: parsed.data.email,
          company_name: parsed.data.company,
          phone: parsed.data.phone || '',
          audience: parsed.data.audience,
          cities: parsed.data.cities,
          ad_formats: parsed.data.adFormats,
          duration: parsed.data.duration,
          budget_range: parsed.data.budget,
          campaign_start_date: parsed.data.campaignStartDate
            ? new Date(parsed.data.campaignStartDate)
            : null,
          additional_info: parsed.data.brief || '',
          objective: parsed.data.objective || null,
          industry: parsed.data.industry || null,
          creative_status: parsed.data.creativeStatus || null,
          target_audience: parsed.data.targetAudience || null,
        },
      })
      console.log("[Admobi API leads] Saved campaign lead:", { id: data.id })
      await publishLive([liveChannel.ops], { topic: "submission", type: "lead", id: data.id })

      // Push notifies ops staff independently of email — must not be
      // skipped just because Resend fails (e.g. invalid API key).
      finishAfterResponse(notifyOpsStaffAlert({
        type: "campaign",
        entityId: data.id,
        submitterName: parsed.data.name,
        submitterCompany: parsed.data.company,
      }))

      await auditPublic({
        app: "web",
        actor_email: parsed.data.email,
        action: "create",
        entity_type: "lead",
        entity_id: data.id,
        summary: `Created lead #${data.id} (${data.company_name})`,
      })

      // Queue confirmation and admin emails (fire-and-forget)
      try {
        const campaignHtml = await renderTemplate(CampaignConfirmation, {
          name: parsed.data.name,
          company: parsed.data.company,
          budget: parsed.data.budget,
        })

        const adminHtml = await renderTemplate(AdminAlert, {
          type: 'campaign',
          submitterName: parsed.data.name,
          submitterEmail: parsed.data.email,
          submitterPhone: parsed.data.phone,
          submitterCompany: parsed.data.company,
          additionalInfo: [
            parsed.data.objective && `Objective: ${parsed.data.objective}`,
            parsed.data.industry && `Industry: ${parsed.data.industry}`,
            parsed.data.campaignStartDate && `Start: ${parsed.data.campaignStartDate}`,
            parsed.data.creativeStatus && `Creative: ${parsed.data.creativeStatus}`,
            parsed.data.targetAudience && `Audience: ${parsed.data.targetAudience}`,
            parsed.data.brief && `Brief: ${parsed.data.brief}`,
          ]
            .filter(Boolean)
            .join(" · "),
        })

        if (await underRecipientEmailCap(req, parsed.data.email)) {
          await sendEmail(
            parsed.data.email,
            "We've received your campaign brief",
            campaignHtml
          ).catch((error) => console.error("[leads] Confirmation email failed:", error))
        }

        await sendAdminEmail(
          `New Campaign Submission: ${parsed.data.company}`,
          adminHtml,
          "campaign"
        )

        console.log("[Admobi API leads] Campaign emails queued")
      } catch (emailError) {
        console.error("[Admobi API leads] Failed to queue emails:", emailError)
        // Don't block response if email queueing fails
      }

      return NextResponse.json({ success: true, data })
    } else {
      const data = await prisma.fleetPartner.create({
        data: {
          email: parsed.data.email,
          company_name: parsed.data.fleetOrCompanyName,
          primary_contact_name: parsed.data.primaryContactName,
          phone: parsed.data.phone,
          city: parsed.data.city,
          fleet_types: parsed.data.fleetTypes,
          fleet_size: String(parsed.data.vehicleCount),
          vehicles_active: parsed.data.vehiclesActive,
          taxi_count:
            parsed.data.taxiCount != null ? String(parsed.data.taxiCount) : null,
          bike_count:
            parsed.data.bikeCount != null ? String(parsed.data.bikeCount) : null,
          operating_cities: parsed.data.operatingCities ?? [],
          ev_status: parsed.data.evStatus || null,
          notes: parsed.data.notes || '',
        },
      })
      console.log("[Admobi API leads] Saved fleet partner:", { id: data.id })
      await publishLive([liveChannel.ops], { topic: "submission", type: "fleet", id: data.id })

      // Push notifies ops staff independently of email — must not be
      // skipped just because Resend fails (e.g. invalid API key).
      finishAfterResponse(notifyOpsStaffAlert({
        type: "fleet",
        entityId: data.id,
        submitterName: parsed.data.primaryContactName,
        submitterCompany: parsed.data.fleetOrCompanyName,
      }))

      await auditPublic({
        app: "web",
        actor_email: parsed.data.email,
        action: "create",
        entity_type: "fleet",
        entity_id: data.id,
        summary: `Created fleet #${data.id} (${data.company_name})`,
      })

      // Queue confirmation and admin emails (fire-and-forget)
      try {
        const fleetHtml = await renderTemplate(FleetPartnerConfirmation, {
          name: parsed.data.primaryContactName,
          company: parsed.data.fleetOrCompanyName,
        })

        const adminFleetHtml = await renderTemplate(AdminAlert, {
          type: 'fleet',
          submitterName: parsed.data.primaryContactName,
          submitterEmail: parsed.data.email,
          submitterPhone: parsed.data.phone,
          submitterCompany: parsed.data.fleetOrCompanyName,
          submitterCity: parsed.data.city,
          additionalInfo: [
            `Fleet types: ${parsed.data.fleetTypes.join(", ")}`,
            `Vehicles: ${parsed.data.vehicleCount}`,
            parsed.data.taxiCount != null && `Taxis: ${parsed.data.taxiCount}`,
            parsed.data.bikeCount != null && `Bikes: ${parsed.data.bikeCount}`,
            parsed.data.operatingCities?.length &&
              `Operating cities: ${parsed.data.operatingCities.join(", ")}`,
            parsed.data.evStatus && `EVs: ${parsed.data.evStatus}`,
            parsed.data.notes && `Notes: ${parsed.data.notes}`,
          ]
            .filter(Boolean)
            .join(" · "),
        })

        if (await underRecipientEmailCap(req, parsed.data.email)) {
          await sendEmail(
            parsed.data.email,
            "We've received your fleet partnership application",
            fleetHtml
          ).catch((error) => console.error("[leads] Confirmation email failed:", error))
        }

        await sendAdminEmail(
          `New Fleet Partnership Application: ${parsed.data.fleetOrCompanyName}`,
          adminFleetHtml,
          "fleet"
        )

        console.log("[Admobi API leads] Fleet emails queued")
      } catch (emailError) {
        console.error("[Admobi API leads] Failed to queue emails:", emailError)
        // Don't block response if email queueing fails
      }

      return NextResponse.json({ success: true, data })
    }
  } catch (error: unknown) {
    console.error('[Admobi API leads] Database error:', error)
    return NextResponse.json({ error: "Failed to save lead" }, { status: 500 })
  }
}
