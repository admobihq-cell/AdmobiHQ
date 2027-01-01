import {
  getAdminEmails,
  getSenderEmail,
  resolveRecipients,
} from "@/lib/email/config"
import { staffEmailsFor } from "@/lib/ops-staff"
import type { OpsAlertType } from "@workspace/ops-contracts"

export type EmailAttachment = { filename: string; /** base64 */ content: string }

/** A stuck request must not hold up everyone after it. */
const TIMEOUT_MS = 15_000
const RETRY_WAIT_MAX_S = 10
const IN_PROGRESS_WAIT_MS = 5_000

export async function sendEmail(
  to: string | string[],
  subject: string,
  html: string,
  options: {
    attachments?: EmailAttachment[]
    replyTo?: string
    from?: string
    /** Headers of the email itself, such as List-Unsubscribe. */
    headers?: Record<string, string>
    /** Resend sends one email per key in 24 hours, so a retry with the same key can't send it twice. */
    idempotencyKey?: string
  } = {},
) {
  const recipients = resolveRecipients(to)
  if (recipients.length === 0) {
    console.warn("[Email] Skipped send: no recipient address")
    return { success: false, skipped: true as const }
  }

  try {
    const post = () =>
      fetch("https://api.resend.com/emails", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${process.env.resend_api_key}`,
          "Content-Type": "application/json",
          ...(options.idempotencyKey ? { "Idempotency-Key": options.idempotencyKey } : {}),
        },
        body: JSON.stringify({
          from: options.from ?? getSenderEmail(),
          to: recipients.length === 1 ? recipients[0] : recipients,
          subject,
          html,
          ...(options.attachments?.length ? { attachments: options.attachments } : {}),
          ...(options.replyTo ? { reply_to: options.replyTo } : {}),
          ...(options.headers ? { headers: options.headers } : {}),
        }),
        signal: AbortSignal.timeout(TIMEOUT_MS),
      })
    // No answer doesn't mean not sent. With a key it is safe to ask again at once, while Resend still remembers it.
    let result = await (options.idempotencyKey ? post().catch(post) : post())
    if (result.status === 429) {
      const wait = Math.min(Number(result.headers?.get("retry-after")) || 1, RETRY_WAIT_MAX_S)
      await new Promise((resolve) => setTimeout(resolve, wait * 1000))
      result = await post()
    }

    let error = result.ok ? "" : await result.text()
    if (options.idempotencyKey && result.status === 409 && error.includes("concurrent_idempotent_requests")) {
      // Resend is still working on our first try, so ask how that one ended.
      await new Promise((resolve) => setTimeout(resolve, IN_PROGRESS_WAIT_MS))
      result = await post()
      error = result.ok ? "" : await result.text()
    }

    if (!result.ok) {
      // Same key, different content (a new link or PDF): Resend already has this message from an earlier try.
      if (!(options.idempotencyKey && result.status === 409 && error.includes("invalid_idempotent_request"))) {
        throw new Error(`Resend error: ${error}`)
      }
      console.warn(`[Email] Already sent under this key: ${options.idempotencyKey}`)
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
  messages: { to: string; subject: string; html: string; headers?: Record<string, string> }[],
  options: { replyTo?: string; pauseMs?: number } = {},
): Promise<{ sent: number; failed: number }> {
  const pauseMs = options.pauseMs ?? 600
  const sleep = (ms: number) => (ms > 0 ? new Promise((r) => setTimeout(r, ms)) : Promise.resolve())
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
          ...(m.headers ? { headers: m.headers } : {}),
          ...(options.replyTo ? { reply_to: options.replyTo } : {}),
        },
      ]
    })
    if (payload.length === 0) {
      failed += chunk.length
      continue
    }
    try {
      const post = () =>
        fetch("https://api.resend.com/emails/batch", {
          method: "POST",
          headers: {
            Authorization: `Bearer ${process.env.resend_api_key}`,
            "Content-Type": "application/json",
          },
          body: JSON.stringify(payload),
        })
      let res = await post()
      if (res.status === 429) {
        // Resend rate limit: honour retry-after once (capped), then give up on this chunk.
        const wait = Math.min(Number(res.headers?.get("retry-after")) || 1, 10) * 1000
        await sleep(pauseMs === 0 ? 0 : wait)
        res = await post()
      }
      if (!res.ok) throw new Error(`Resend batch error: ${await res.text()}`)
      sent += payload.length
      failed += chunk.length - payload.length
    } catch (error) {
      console.error("[Email] Batch send failed:", error)
      failed += chunk.length
    }
    if (i + BATCH_SIZE < messages.length) await sleep(pauseMs)
  }
  return { sent, failed }
}

/**
 * An alert to ops: always the shared inbox (ADMIN_EMAIL), plus the staff who get `type` by email
 * (Settings → My alerts). "system" is for the shared inbox only.
 */
export async function sendAdminEmail(subject: string, html: string, type: OpsAlertType | "system") {
  const staff = type === "system" ? [] : await staffEmailsFor(type)
  return sendEmail([...getAdminEmails(), ...staff], subject, html)
}
