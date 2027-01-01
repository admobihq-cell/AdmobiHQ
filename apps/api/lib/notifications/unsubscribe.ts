import { createHmac, timingSafeEqual } from "node:crypto"

import { NOTIFICATION_AUDIENCES, OPTIONAL_NOTIFICATIONS, type NotificationAudience, type OptionalNotificationType } from "@workspace/ops-contracts"

export type UnsubscribeChoice = { audience: NotificationAudience; clerkUserId: string; type: OptionalNotificationType }

const secret = () => process.env.UNSUBSCRIBE_SECRET?.trim() || null

/** Without the secret no email can carry a way out, so optional email must not go. */
export const canUnsubscribe = () => secret() !== null

const sign = (body: string, key: string) => createHmac("sha256", key).update(`unsubscribe:v1:${body}`).digest()

/** Never expires: a link in an old email must still work. Null without the secret. */
export function unsubscribeToken({ audience, clerkUserId, type }: UnsubscribeChoice): string | null {
  const key = secret()
  if (!key) return null
  const body = Buffer.from(JSON.stringify([audience, clerkUserId, type])).toString("base64url")
  return `${body}.${sign(body, key).toString("base64url")}`
}

/** What a link turns off, or null if we didn't make it. */
export function readUnsubscribeToken(token: string): UnsubscribeChoice | null {
  const key = secret()
  const [body, signature, extra] = token.split(".")
  if (!key || !body || !signature || extra !== undefined) return null
  const given = Buffer.from(signature, "base64url")
  const expected = sign(body, key)
  if (given.length !== expected.length || !timingSafeEqual(given, expected)) return null
  try {
    const [audience, clerkUserId, type] = JSON.parse(Buffer.from(body, "base64url").toString()) as [NotificationAudience, string, OptionalNotificationType]
    return NOTIFICATION_AUDIENCES.includes(audience) && clerkUserId && Object.hasOwn(OPTIONAL_NOTIFICATIONS, type) ? { audience, clerkUserId, type } : null
  } catch {
    return null
  }
}

const origin = (value: string | undefined, fallback: string) => (value?.trim() || fallback).replace(/\/$/, "")

/** The page with the button, on the advertiser site for drivers too. Opening it changes nothing. */
export const unsubscribePageUrl = (token: string) => `${origin(process.env.NEXT_PUBLIC_APP_URL, "https://app.admobihq.com")}/unsubscribe/${token}`

/** For the mail app's own unsubscribe button, which POSTs straight to the API. */
export const unsubscribeHeaders = (token: string) => ({
  "List-Unsubscribe": `<${origin(process.env.NEXT_PUBLIC_API_URL, "https://api.admobihq.com")}/v1/public/unsubscribe/${token}>`,
  "List-Unsubscribe-Post": "List-Unsubscribe=One-Click",
})
