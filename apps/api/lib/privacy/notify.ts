import { renderTemplate } from "@/lib/email/render-template"
import { sendEmail, sendEmailBatch } from "@/lib/email/send-email"
import { OrgDeleted } from "@/lib/email/templates/OrgDeleted"
import { PrivacyActivity } from "@/lib/email/templates/PrivacyActivity"

function nairobiNow(): string {
  const when = new Intl.DateTimeFormat("en-KE", {
    dateStyle: "medium",
    timeStyle: "short",
    timeZone: "Africa/Nairobi",
  }).format(new Date())
  return `${when} (Nairobi)`
}

/** Tells every former member their organization is gone. Never throws, as below. */
export async function notifyOrgDeleted(input: {
  orgName: string
  actorName: string
  emails: string[]
}): Promise<void> {
  if (!input.emails.length) return
  try {
    const html = await renderTemplate(OrgDeleted, {
      orgName: input.orgName,
      actorName: input.actorName,
      when: nairobiNow(),
    })
    // One message each, so members don't see each other's addresses.
    await sendEmailBatch(input.emails.map((to) => ({ to, subject: `${input.orgName} was deleted from Admobi`, html })))
  } catch (error) {
    console.error("[privacy] organization deletion email failed:", error)
  }
}

/**
 * Tells the account owner a data export or deletion just happened. Never
 * throws: the export or deletion already succeeded and must not fail on email.
 */
export async function notifyPrivacyActivity(input: {
  kind: "export" | "deletion"
  email: string | null | undefined
  name: string | null | undefined
  sections?: string[]
}): Promise<void> {
  if (!input.email) return
  try {
    const html = await renderTemplate(PrivacyActivity, {
      kind: input.kind,
      name: input.name?.trim() || "there",
      when: nairobiNow(),
      sections: input.sections,
    })
    await sendEmail(
      input.email,
      input.kind === "export" ? "Your Admobi data was downloaded" : "Your Admobi account was deleted",
      html,
    )
  } catch (error) {
    console.error("[privacy] notification email failed:", error)
  }
}
