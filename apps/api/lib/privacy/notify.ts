import { renderTemplate } from "@/lib/email/render-template"
import { sendEmail } from "@/lib/email/send-email"
import { PrivacyActivity } from "@/lib/email/templates/PrivacyActivity"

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
    const when = new Intl.DateTimeFormat("en-KE", {
      dateStyle: "medium",
      timeStyle: "short",
      timeZone: "Africa/Nairobi",
    }).format(new Date())
    const html = await renderTemplate(PrivacyActivity, {
      kind: input.kind,
      name: input.name?.trim() || "there",
      when: `${when} (Nairobi)`,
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
