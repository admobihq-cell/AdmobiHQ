import { z } from "zod"

import { nairobiDay } from "./analytics"
import type { CustomerBillingDocumentDto } from "./billing-document"

/** Paystack's KES minimum. A smaller balance is refused here, never rounded up. */
export const MIN_ONLINE_PAYMENT_KES = 3

/** What a customer answers a quote with. Ops still turns an accepted quote into an invoice. */
export const documentDecisionSchema = z.discriminatedUnion("decision", [
  z.strictObject({ decision: z.literal("accepted") }),
  z.strictObject({ decision: z.literal("declined"), reason: z.string().trim().max(1000).optional() }),
])
export type DocumentDecisionInput = z.infer<typeof documentDecisionSchema>

/** Starting a checkout sends no body: the amount is always the balance on our side. */
export type CheckoutStartDto = { authorizationUrl: string; reference: string; amountKes: number }

/** What a customer can do with a document now, given the permission and the `invoice_payments` flag. The API enforces the same rules. */
export function customerDocumentActions(
  doc: Pick<CustomerBillingDocumentDto, "kind" | "status" | "totalKes" | "balanceKes" | "dueDate" | "converted">,
  today: string = nairobiDay(new Date()),
): { pay: boolean; /** What paying charges: never more than the invoice. */ payKes: number; answer: boolean } {
  const sent = doc.status === "sent"
  return {
    pay: doc.kind === "invoice" && sent && doc.balanceKes >= MIN_ONLINE_PAYMENT_KES,
    payKes: Math.min(doc.balanceKes, doc.totalKes),
    answer: doc.kind === "quote" && sent && !doc.converted && doc.dueDate >= today,
  }
}
