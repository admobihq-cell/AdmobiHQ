import type { BillingDocumentDto } from "@workspace/ops-contracts"
import { documentPaymentLabel, exactKes, quoteAnswer } from "@workspace/ops-contracts/billing-format"

import { Money } from "@workspace/ui/components/private-amounts"
import { formatDay } from "@/components/finances/billing-status"

/** Total / paid / balance and the payments recorded against a sent invoice. */
export function PaymentsPanel({ doc }: { doc: BillingDocumentDto }) {
  const stats = [
    { label: "Total", value: exactKes(doc.totalKes) },
    { label: "Paid", value: exactKes(doc.paidKes) },
    doc.overpaidKes
      ? { label: "Overpaid by", value: exactKes(doc.overpaidKes), emphasis: true }
      : { label: "Balance", value: exactKes(doc.balanceKes), emphasis: doc.balanceKes > 0 },
  ]
  return (
    <section aria-labelledby="payments-heading" className="rounded-lg border bg-card p-4">
      <h2 id="payments-heading" className="mb-3 text-sm font-medium">
        Payments
      </h2>
      <dl className="grid grid-cols-[repeat(auto-fit,minmax(9rem,1fr))] gap-3">
        {stats.map((s) => (
          <div key={s.label} className="flex flex-col gap-0.5">
            <dt className="text-xs text-muted-foreground">{s.label}</dt>
            <dd className={s.emphasis ? "font-semibold tabular-nums text-destructive" : "font-semibold tabular-nums"}><Money>{s.value}</Money></dd>
          </div>
        ))}
      </dl>
      {doc.overpaidKes ? (
        <p className="mt-3 text-sm text-muted-foreground">
          More came in than was owed. To send an online payment back, refund it in the Paystack dashboard; it then comes off here by itself.
        </p>
      ) : null}
      {doc.payments.length === 0 ? (
        <p className="mt-3 border-t pt-3 text-sm text-muted-foreground">No payments recorded yet.</p>
      ) : (
        <ul className="mt-3 flex flex-col divide-y border-t">
          {doc.payments.map((p) => (
            <li key={p.id} className="flex items-center justify-between gap-3 py-2.5 text-sm">
              <div className="flex min-w-0 flex-col">
                <span>
                  {formatDay(p.paidOn)} · {documentPaymentLabel(p)}
                </span>
                {p.reference || p.note ? (
                  <span className="text-xs text-muted-foreground wrap-anywhere">{[p.reference, p.note].filter(Boolean).join(" · ")}</span>
                ) : null}
              </div>
              <span className="shrink-0 font-medium tabular-nums"><Money>{exactKes(p.amountKes)}</Money></span>
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}

/** Who answered a quote, when, and why they said no. Nothing until it's answered. */
export function QuoteAnswer({ doc }: { doc: BillingDocumentDto }) {
  const answer = doc.kind === "quote" ? quoteAnswer(doc) : null
  if (!answer) return null
  return (
    <section aria-labelledby="answer-heading" className="rounded-lg border bg-card p-4 text-sm">
      <h2 id="answer-heading" className="mb-1 font-medium">
        Answer
      </h2>
      <p className="wrap-anywhere">{answer}</p>
      {doc.status === "declined" ? (
        <p className="mt-2 wrap-anywhere whitespace-pre-wrap text-muted-foreground">
          {doc.declineReason ? `Reason: ${doc.declineReason}` : "No reason given."}
        </p>
      ) : null}
    </section>
  )
}
