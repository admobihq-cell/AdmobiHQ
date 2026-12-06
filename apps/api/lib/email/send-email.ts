import {
  getAdminEmails,
  getSenderEmail,
  resolveRecipients,
} from "@/lib/email/config"

export type EmailAttachment = { filename: string; /** base64 */ content: string }

export async function sendEmail(
  to: string | string[],
  subject: string,
  html: string,
  options: { attachments?: EmailAttachment[]; replyTo?: string } = {},
) {
  const recipients = resolveRecipients(to)
  if (recipients.length === 0) {
    console.warn("[Email] Skipped send: no recipient address")
    return { success: false, skipped: true as const }
  }

  try {
    const result = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${process.env.resend_api_key}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        from: getSenderEmail(),
        to: recipients.length === 1 ? recipients[0] : recipients,
        subject,
        html,
        ...(options.attachments?.length ? { attachments: options.attachments } : {}),
        ...(options.replyTo ? { reply_to: options.replyTo } : {}),
      }),
    })

    if (!result.ok) {
      const error = await result.text()
      throw new Error(`Resend error: ${error}`)
    }

    console.log(`[Email] Email sent to ${recipients.join(", ")}`)
    return { success: true, to: recipients }
  } catch (error) {
    console.error(`[Email] Failed to send email to ${recipients.join(", ")}:`, error)
    throw error
  }
}

const BATCH_SIZE = 100 // Resend's batch endpoint limit

/**
 * Sends many different emails through Resend's batch endpoint, 100 a call. Never throws:
 * a failed or unreachable chunk counts all its messages as failed, so one bad call can't
 * stop the rest of an outreach send. `resolveRecipients` still applies per message, so the
 * development redirect holds.
 */
export async function sendEmailBatch(
  messages: { to: string; subject: string; html: string }[],
  options: { replyTo?: string } = {},
): Promise<{ sent: number; failed: number }> {
  let sent = 0
  let failed = 0
  for (let i = 0; i < messages.length; i += BATCH_SIZE) {
    const chunk = messages.slice(i, i + BATCH_SIZE)
    const payload = chunk.flatMap((m) => {
      const to = resolveRecipients(m.to)
      if (to.length === 0) return []
      return [
        {
          from: getSenderEmail(),
          to,
          subject: m.subject,
          html: m.html,
          ...(options.replyTo ? { reply_to: options.replyTo } : {}),
        },
      ]
    })
    if (payload.length === 0) {
      failed += chunk.length
      continue
    }
    try {
      const res = await fetch("https://api.resend.com/emails/batch", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${process.env.resend_api_key}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify(payload),
      })
      if (!res.ok) throw new Error(`Resend batch error: ${await res.text()}`)
      sent += payload.length
      failed += chunk.length - payload.length
    } catch (error) {
      console.error("[Email] Batch send failed:", error)
      failed += chunk.length
    }
  }
  return { sent, failed }
}

export async function sendAdminEmail(subject: string, html: string) {
  return sendEmail(getAdminEmails(), subject, html)
}
