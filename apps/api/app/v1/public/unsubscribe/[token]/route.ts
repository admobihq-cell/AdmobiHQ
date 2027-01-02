import { NextResponse } from "next/server"

import { OPTIONAL_NOTIFICATIONS, type UnsubscribeDto } from "@workspace/ops-contracts"
import { SENT_WITH } from "@workspace/ops-contracts/notification-choices"

import { jsonError } from "@/lib/api-utils"
import { customerClerkClient } from "@/lib/customer/customer-clerk"
import { driverClerkClient } from "@/lib/driver/driver-clerk"
import { savePreference } from "@/lib/notifications/preferences"
import { readUnsubscribeToken, unsubscribePageUrl, type UnsubscribeChoice } from "@/lib/notifications/unsubscribe"
import { optedIn } from "@/lib/notifications/wants"
import { flagLaunchedAt } from "@/lib/platform-flags"
import { prisma } from "@/lib/prisma"
import { checkRateLimit } from "@/lib/rate-limit"

type Params = { params: Promise<{ token: string }> }

const NO_STORE = { "Cache-Control": "no-store" }

/** The signed link is the credential. Limited per link, not per address: mail providers press the button from shared servers. */
async function openLink(req: Request, params: Params["params"]) {
  const choice = readUnsubscribeToken((await params).token)
  if (!choice) return { error: jsonError("This link doesn't work. You can change your emails in settings.", 404) }
  const { audience, clerkUserId, type } = choice
  const limited = await checkRateLimit(req, "unsubscribe", { limit: 30, windowSeconds: 60, identifier: `${audience}:${clerkUserId}:${type}` })
  return limited ? { error: limited } : { choice }
}

/** Links never expire, so one can outlive its account. Only a clear "no such person" counts: a failed lookup doesn't. */
async function accountDeleted({ audience, clerkUserId }: UnsubscribeChoice): Promise<boolean> {
  try {
    await (audience === "driver" ? driverClerkClient : customerClerkClient).users.getUser(clerkUserId)
    return false
  } catch (error) {
    return (error as { status?: number }).status === 404
  }
}

/** Says which email, never whose. */
async function reply({ type }: UnsubscribeChoice, subscribed: boolean) {
  const flag = SENT_WITH[type]
  let inSettings = flag === null
  try {
    if (flag !== null) inSettings = (await flagLaunchedAt(flag)) !== null
  } catch (error) {
    // Only decides what the page says about settings. After POST the choice is saved, so this may not turn either answer into a failure.
    console.error("[unsubscribe] Couldn't read if settings has a switch for it:", error)
  }
  return NextResponse.json({ type, label: OPTIONAL_NOTIFICATIONS[type].label, subscribed, inSettings } satisfies UnsubscribeDto, { headers: NO_STORE })
}

/** Changes nothing: email scanners open links by themselves. A browser sent here by a mail app goes to the page with the button. */
export async function GET(req: Request, { params }: Params) {
  const { choice, error } = await openLink(req, params)
  if (error) return error
  if (req.headers.get("accept")?.includes("text/html")) {
    return NextResponse.redirect(unsubscribePageUrl((await params).token), { status: 302, headers: NO_STORE })
  }
  const { audience, clerkUserId, type } = choice
  return reply(choice, (await optedIn(audience, [clerkUserId], type, "email")).has(clerkUserId) && !(await accountDeleted(choice)))
}

/** The page's button, and the mail app's own, which posts a form we have no use for. Turning it back on happens in settings. */
export async function POST(req: Request, { params }: Params) {
  const { choice, error } = await openLink(req, params)
  if (error) return error
  const { audience, clerkUserId, type } = choice
  // Saved first, so a slow sign-in service can't lose it.
  await savePreference(audience, clerkUserId, { type, channel: "email", enabled: false })
  // Nobody is left to write to, so keep nothing about them.
  if (await accountDeleted(choice)) await prisma.notificationPreference.deleteMany({ where: { audience, clerk_user_id: clerkUserId } })
  return reply(choice, false)
}
