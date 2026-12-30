"use client"

import Link from "next/link"
import { useSearchParams } from "next/navigation"

import { Button } from "@workspace/ui/components/button"
import { Card, CardContent } from "@workspace/ui/components/card"
import { useReceiptPrinterStage } from "@workspace/ui/components/receipt-printer"

import { PaymentPrinter } from "@/components/billing/payment-printer"
import { loadFailedForNow, useCheckoutCampaign } from "@/lib/use-campaigns"
import { usePaymentStatus, type PaymentStatusView } from "@/lib/use-payments"

/** Where Paystack sends the payer back. Polls until the webhook (or our own verify) settles it. */
export function PaymentReturnView() {
  const params = useSearchParams()
  const reference = params.get("reference") ?? params.get("trxref")
  const status = usePaymentStatus(reference)
  const retry = useCheckoutCampaign()
  const view = status.data

  const failed = view?.status === "failed" || view?.status === "abandoned"

  // Only a 404 means there is no such payment. Anything else may pass, and nothing polls without an answer.
  if (reference && !view && loadFailedForNow(status.error)) {
    return (
      <Notice title="We couldn't check your payment" body="If money left your account, it is safe and will show in your balance.">
        <Button loading={status.isFetching} loadingText="Checking…" onClick={() => void status.refetch()}>
          Check again
        </Button>
      </Notice>
    )
  }

  if (!reference || (status.isError && !view)) {
    return (
      <Notice title="We couldn't find that payment" body="If money left your account, it will show in your balance shortly.">
        <Button asChild variant="outline">
          <Link href="/billing">Go to billing</Link>
        </Button>
      </Notice>
    )
  }

  if (failed) {
    return (
      <Notice title="Payment didn't go through" body="Nothing was charged. You can try again.">
        {view.campaignId ? (
          <Button
            loading={retry.isPending || retry.isSuccess}
            loadingText="Opening payment…"
            onClick={() => retry.mutate(view.campaignId!)}
          >
            Try again
          </Button>
        ) : (
          <Button asChild>
            <Link href={`/billing?topup=${Math.round(view.amountKes)}`}>Try again</Link>
          </Button>
        )}
      </Notice>
    )
  }

  if (view?.status === "amount_mismatch") {
    return (
      <Notice
        title="We're checking your payment"
        body="Your payment needs a manual check. We'll update you within one working day."
      />
    )
  }

  return <PrintedReceipt view={view} reference={reference} gaveUp={status.gaveUp} />
}

/** Pending: the printer works. Settled: it prints the receipt, then offers the next step. */
function PrintedReceipt({ view, reference, gaveUp }: { view?: PaymentStatusView; reference: string; gaveUp: boolean }) {
  const paid = view?.status === "success"
  const stage = useReceiptPrinterStage(paid)
  // Paid, but not in review: the space went while they paid, or there is more to pay.
  const waiting = view?.campaignSubmitted === false
  const purpose = view?.campaignId ? "Campaign payment" : "Balance top-up"

  return (
    <div className="mx-auto flex w-full max-w-sm flex-1 flex-col items-center justify-center gap-6 py-10">
      <PaymentPrinter
        stage={stage}
        gaveUp={gaveUp}
        reference={reference}
        payment={view}
        purpose={purpose}
        slowNote="Taking longer than usual. We'll notify you when it lands."
        note={view?.campaignId && !waiting ? "Added to your balance. Your campaign is with our team for review." : "Added to your balance."}
      />

      {stage === "complete" && waiting ? (
        <p role="status" className="text-center text-sm">
          Your money is safe in your balance, but your campaign hasn&apos;t gone to review yet. Open it to check the space
          and submit.
        </p>
      ) : null}
      {stage === "complete" ? (
        <div className="flex flex-wrap justify-center gap-2">
          <Button asChild variant="outline">
            <Link href="/billing?tab=invoices">View invoice</Link>
          </Button>
          <Button asChild>
            <Link href={!view?.campaignId ? "/billing" : waiting ? `/campaigns/new?id=${view.campaignId}` : `/campaigns/${view.campaignId}`}>
              {!view?.campaignId ? "Go to billing" : waiting ? "Finish and submit" : "Back to campaign"}
            </Link>
          </Button>
        </div>
      ) : gaveUp ? (
        <Button asChild variant="outline">
          <Link href="/billing">Go to billing</Link>
        </Button>
      ) : null}
    </div>
  )
}

function Notice({ title, body, children }: { title: string; body: string; children?: React.ReactNode }) {
  return (
    <div className="mx-auto flex w-full max-w-md flex-1 flex-col justify-center py-10">
      <Card>
        <CardContent className="flex flex-col items-center gap-4 py-10 text-center" aria-live="polite">
          <h1 className="text-xl font-semibold">{title}</h1>
          <p className="text-sm text-muted-foreground">{body}</p>
          {children}
        </CardContent>
      </Card>
    </div>
  )
}
