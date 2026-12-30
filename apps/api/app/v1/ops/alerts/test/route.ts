import { NextResponse } from "next/server"

import { alertTestSchema } from "@workspace/ops-contracts"

import { jsonError, parseJsonBody, requireOpsAccess } from "@/lib/api-utils"
import { renderTemplate } from "@/lib/email/render-template"
import { sendEmail } from "@/lib/email/send-email"
import { MoneyUpdate } from "@/lib/email/templates/MoneyUpdate"
import { prisma } from "@/lib/prisma"
import { sendExpoPushMessages } from "@/lib/push/expo-push"

const TITLE = "Test alert"
const BODY = "Your Admobi alerts are working."

/** Sends one alert to the person who asked, and nobody else. */
export async function POST(req: Request) {
  const auth = await requireOpsAccess()
  if (auth.error) return auth.error
  const { access } = auth

  const parsed = await parseJsonBody(req, alertTestSchema)
  if ("error" in parsed) return parsed.error

  if (parsed.data.channel === "email") {
    try {
      await sendEmail(access.email, TITLE, await renderTemplate(MoneyUpdate, { title: TITLE, body: BODY }))
    } catch {
      return jsonError("The email didn't send. Try again, or tell an admin.", 502)
    }
    return NextResponse.json({ sentTo: access.email })
  }

  const tokens = await prisma.opsPushToken.findMany({ where: { clerk_user_id: access.userId }, select: { expo_push_token: true } })
  if (tokens.length === 0) return jsonError("Sign in to the ops app on your phone first", 409)
  const { outcomes } = await sendExpoPushMessages(
    tokens.map((t) => ({
      to: t.expo_push_token,
      title: TITLE,
      body: BODY,
      sound: "default" as const,
      channelId: "default",
      priority: "high" as const,
      data: { type: "test", href: "/(ops)" },
    })),
  )
  const sent = outcomes.filter((outcome) => outcome.status === "queued").length
  if (sent === 0) return jsonError("The phone alert didn't send. Sign out of the ops app and in again.", 502)
  return NextResponse.json({ sentTo: sent === 1 ? "1 phone" : `${sent} phones` })
}
