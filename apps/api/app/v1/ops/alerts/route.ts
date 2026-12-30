import { NextResponse } from "next/server"

import { alertPreferenceSchema, mayGetAlert, toMyAlerts, type MyAlertsDto } from "@workspace/ops-contracts"

import { jsonError, parseJsonBody, requireOpsAccess } from "@/lib/api-utils"
import { prisma } from "@/lib/prisma"

/** What the signed-in member of staff is alerted about. */
export async function GET() {
  const auth = await requireOpsAccess()
  if (auth.error) return auth.error
  const { access } = auth

  const [saved, phones] = await Promise.all([
    prisma.opsAlertPreference.findMany({ where: { clerk_user_id: access.userId } }),
    prisma.opsPushToken.count({ where: { clerk_user_id: access.userId } }),
  ])
  return NextResponse.json({ alerts: toMyAlerts(access, saved), email: access.email, phones } satisfies MyAlertsDto)
}

/** Turn one alert on or off, for yourself only. */
export async function PATCH(req: Request) {
  const auth = await requireOpsAccess()
  if (auth.error) return auth.error
  const { access } = auth

  const parsed = await parseJsonBody(req, alertPreferenceSchema)
  if ("error" in parsed) return parsed.error
  const { type, channel, enabled } = parsed.data
  if (!mayGetAlert(access, type, channel)) return jsonError("Your role doesn't get this alert", 403)

  const key = { clerk_user_id: access.userId, type, channel }
  await prisma.opsAlertPreference.upsert({
    where: { clerk_user_id_type_channel: key },
    create: { ...key, enabled },
    update: { enabled },
  })
  return NextResponse.json({ type, channel, enabled })
}
