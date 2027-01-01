import { NextResponse } from "next/server"

import { documentDecisionSchema } from "@workspace/ops-contracts"

import { AccountRestrictedError, restrictedResponse, restrictionNow } from "@/lib/access/restrictions"
import { auditFromCustomerUser } from "@/lib/audit"
import { jsonError, parseId, parseJsonBody, requireCustomerPermissionAccess } from "@/lib/api-utils"
import { answerQuote } from "@/lib/billing/documents"
import { notifyQuoteAnswered } from "@/lib/payments/money-notify"

type Params = { params: Promise<{ id: string }> }

/**
 * Accept or decline a quote, once, until its expiry date. Ops still makes the invoice. Needs `billing:write`.
 * A suspended organization may decline, which commits it to nothing. Accepting is agreeing to new work it couldn't
 * pay for or run.
 */
export async function POST(req: Request, { params }: Params) {
  const auth = await requireCustomerPermissionAccess("billing:write", { allow: "suspended_org" })
  if (auth.error) return auth.error
  const { userId, orgId } = auth.access

  const id = parseId((await params).id)
  if (!id) return jsonError("Invalid id", 400)

  const parsed = await parseJsonBody(req, documentDecisionSchema)
  if ("error" in parsed) return parsed.error

  if (parsed.data.decision === "accepted") {
    const suspended = await restrictionNow("org", orgId)
    if (suspended) return restrictedResponse(new AccountRestrictedError(suspended))
  }

  const result = await answerQuote(orgId, id, userId, parsed.data)
  if (result === "not_found") return jsonError("Not found", 404)
  if ("conflict" in result) return jsonError(result.conflict, 409)

  await auditFromCustomerUser(userId, {
    action: "billing_document.status_changed",
    entity_type: "billing_document",
    entity_id: id,
    summary: `${parsed.data.decision === "accepted" ? "Accepted" : "Declined"} quote ${result.number}`,
    metadata: { decision: parsed.data.decision, reason: result.declineReason },
  })
  await notifyQuoteAnswered({ orgId, document: { id, number: result.number }, decision: parsed.data.decision, reason: result.declineReason ?? null })
  return NextResponse.json(result)
}
