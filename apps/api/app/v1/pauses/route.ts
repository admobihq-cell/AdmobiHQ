import { NextResponse } from "next/server"

import { canResume, PAUSE_COPY, PAUSE_KEYS, pauseRowKey, pauseUpdateSchema, toPauseDtos } from "@workspace/ops-contracts"

import { jsonError, parseJsonBody, requireOpsPermissionAccess } from "@/lib/api-utils"
import { auditFromOpsUser } from "@/lib/audit"
import { renderTemplate } from "@/lib/email/render-template"
import { sendAdminEmail } from "@/lib/email/send-email"
import { MoneyUpdate } from "@/lib/email/templates/MoneyUpdate"
import { finishAfterResponse } from "@/lib/finish-after-response"
import { alertOpsFinance } from "@/lib/payments/money-notify"
import { prisma } from "@/lib/prisma"
import { liveChannel, publishLive } from "@/lib/realtime"

const ROW_KEYS = PAUSE_KEYS.map(pauseRowKey)

export async function GET() {
  const auth = await requireOpsPermissionAccess("flags")
  if (auth.error) return auth.error

  const rows = await prisma.platformFlag.findMany({ where: { key: { in: ROW_KEYS } } })
  return NextResponse.json({ items: toPauseDtos(rows) })
}

/** Pause or resume one part of Admobi. Resuming money also needs the permission for that money. */
export async function PATCH(req: Request) {
  const auth = await requireOpsPermissionAccess("flags")
  if (auth.error) return auth.error
  const { access } = auth

  const parsed = await parseJsonBody(req, pauseUpdateSchema)
  if ("error" in parsed) return parsed.error
  const input = parsed.data
  const { label } = PAUSE_COPY[input.key]

  if (!input.paused && !canResume(access, input.key)) {
    return jsonError(`You can pause ${label.toLowerCase()}, but your role can't start them again. Ask an admin.`, 403)
  }

  const key = pauseRowKey(input.key)
  const data = input.paused
    ? {
        enabled: true,
        reason: input.reason,
        message: input.message,
        remind_at: input.remindInHours ? new Date(Date.now() + input.remindInHours * 3_600_000) : null,
        updated_by_email: access.email,
      }
    : { enabled: false, reason: null, message: null, remind_at: null, updated_by_email: access.email }
  const row = await prisma.platformFlag.upsert({ where: { key }, create: { key, ...data }, update: data })

  await auditFromOpsUser(access, {
    action: "update",
    entity_type: "platform_flag",
    entity_id: key,
    summary: input.paused ? `Paused ${label.toLowerCase()}: ${input.reason}` : `Resumed ${label.toLowerCase()}`,
  })
  await publishLive([liveChannel.ops], { topic: "pause", actor: access.userId })

  const title = `${label} ${input.paused ? "paused" : "running again"}`
  const body = input.paused ? `Paused by ${access.email}. Reason: ${input.reason}` : `Resumed by ${access.email}.`
  finishAfterResponse(announce(input.key, title, body))

  return NextResponse.json(toPauseDtos([row]).find((p) => p.key === input.key))
}

async function announce(key: string, title: string, body: string) {
  if (key === "payments" || key === "payouts") return alertOpsFinance({ title, body, email: true })
  try {
    await sendAdminEmail(title, await renderTemplate(MoneyUpdate, { title, body }), "system")
  } catch (error) {
    console.error("[pauses] email failed:", error)
  }
}
