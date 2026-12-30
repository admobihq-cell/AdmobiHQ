import { NextResponse } from "next/server"
import type { Prisma } from "@prisma/client"

import {
  changedFields,
  changedPaymentFields,
  COMPANY_FIELD_LABEL,
  companyUpdateSchema,
  type CompanyDetails,
  type CompanyDto,
  type PaymentField,
} from "@workspace/ops-contracts"

import { jsonError, parseJsonBody, requireOpsAdminAccess } from "@/lib/api-utils"
import { auditFromOpsUser } from "@/lib/audit"
import { loadCompany } from "@/lib/billing/company"
import { getAdminEmails } from "@/lib/email/config"
import { renderTemplate } from "@/lib/email/render-template"
import { sendEmail } from "@/lib/email/send-email"
import { MoneyUpdate } from "@/lib/email/templates/MoneyUpdate"
import { finishAfterResponse } from "@/lib/finish-after-response"
import { opsAdminEmails } from "@/lib/ops-staff"
import { prisma } from "@/lib/prisma"

async function companyDto(): Promise<CompanyDto> {
  const [details, row] = await Promise.all([
    loadCompany(),
    prisma.companySettings.findUnique({ where: { id: 1 }, select: { updated_by_email: true, updated_at: true } }),
  ])
  return { details, updated_by_email: row?.updated_by_email ?? null, updated_at: row?.updated_at.toISOString() ?? null }
}

export async function GET() {
  const auth = await requireOpsAdminAccess()
  if (auth.error) return auth.error
  return NextResponse.json(await companyDto())
}

/** Changes the fields sent. New bank or paybill details need `confirmPayment`, and every admin is emailed. */
export async function PATCH(req: Request) {
  const auth = await requireOpsAdminAccess()
  if (auth.error) return auth.error
  const { access } = auth

  const parsed = await parseJsonBody(req, companyUpdateSchema)
  if ("error" in parsed) return parsed.error

  const before = await loadCompany()
  const after: CompanyDetails = { ...before, ...parsed.data.details }
  const changed = changedFields(before, after)
  if (changed.length === 0) return NextResponse.json(await companyDto())

  const payment = changedPaymentFields(before, after)
  if (payment.length > 0 && !parsed.data.confirmPayment) {
    return jsonError("Check the new bank and paybill details, then confirm them.", 409, { payment })
  }

  const data = { details: after as Prisma.InputJsonObject, updated_by_email: access.email }
  await prisma.companySettings.upsert({ where: { id: 1 }, create: { id: 1, ...data }, update: data })

  await auditFromOpsUser(access, {
    action: "update",
    entity_type: "company_settings",
    entity_id: 1,
    summary: `Changed company details: ${changed.map((field) => COMPANY_FIELD_LABEL[field]).join(", ")}`,
    metadata: Object.fromEntries(payment.map((field) => [field, `${masked(field, before)} → ${masked(field, after)}`])),
  })
  if (payment.length > 0) finishAfterResponse(tellAdmins(access.email, payment, before, after))

  return NextResponse.json(await companyDto())
}

/** Numbers are cut to the last four digits: this goes to email and Activity. */
function masked(field: PaymentField, details: CompanyDetails): string {
  const value = details[field]
  if (!value) return "empty"
  return field === "accountNumber" || field === "paybill" || field === "paybillAccount" ? `…${value.slice(-4)}` : value
}

/** Nobody can opt out of this one: a wrong account number loses real money. */
async function tellAdmins(by: string, payment: PaymentField[], before: CompanyDetails, after: CompanyDetails) {
  try {
    const title = "Admobi's payment details changed"
    const lines = payment.map((field) => `${COMPANY_FIELD_LABEL[field]}: ${masked(field, before)} → ${masked(field, after)}`)
    const body = `${by} changed where customers pay. ${lines.join(". ")}. If this wasn't expected, open Settings → Company & billing now.`
    await sendEmail([...getAdminEmails(), ...(await opsAdminEmails())], title, await renderTemplate(MoneyUpdate, { title, body }))
  } catch (error) {
    console.error("[company] couldn't email the admins:", error)
  }
}
