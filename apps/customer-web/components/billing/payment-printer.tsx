import { formatKes } from "@workspace/ops-contracts"
import { formatDate } from "@workspace/ops-contracts/billing-format"
import { PAYMENT_CHANNELS } from "@workspace/ops-contracts/wallet"
import { ReceiptPrinter, type ReceiptPrinterStage } from "@workspace/ui/components/receipt-printer"

type PrinterProps = {
  stage: ReceiptPrinterStage
  /** Still no answer after a few minutes. */
  gaveUp: boolean
  reference: string
  /** Undefined until the first answer. */
  payment?: { amountKes: number; paidAt: string | null; channel: string | null; invoiceNumber: string | null; reference?: string }
  purpose: string
  slowNote: string
  /** The small print under the total. */
  note: string
}

/** Works while a payment is confirmed, then prints its receipt. */
export function PaymentPrinter({ stage, gaveUp, reference, payment, purpose, slowNote, note }: PrinterProps) {
  const paid = stage !== "processing"
  const amount = payment ? formatKes(payment.amountKes) : "KES —"
  return (
    <ReceiptPrinter.Root stage={stage} aria-label="Payment confirmation">
      <ReceiptPrinter.Machine>
        <ReceiptPrinter.Header>
          <span className="pt-1 pl-1 text-[10px] font-semibold tracking-[0.25em] text-zinc-400 uppercase">Admobi</span>
          <span aria-hidden className="mt-1.5 mr-1 flex gap-1.5">
            <span className={`size-1.5 rounded-full ${paid ? "bg-green-400" : "bg-zinc-600"}`} />
            <span className={`size-1.5 rounded-full ${paid ? "bg-zinc-600" : "animate-pulse bg-amber-400"}`} />
          </span>
        </ReceiptPrinter.Header>
        <ReceiptPrinter.Screen>
          <ReceiptPrinter.Status>
            {stage === "processing" ? (gaveUp ? "Still confirming" : "Confirming payment") : undefined}
          </ReceiptPrinter.Status>
          <p className="mt-4 font-mono text-2xl tabular-nums">{amount}</p>
          <p className="mt-1 text-xs text-zinc-500">
            {stage === "processing"
              ? gaveUp
                ? slowNote
                : "Approve the M-Pesa prompt on your phone if you haven't yet."
              : purpose}
          </p>
        </ReceiptPrinter.Screen>
      </ReceiptPrinter.Machine>

      <ReceiptPrinter.Output>
        <ReceiptPrinter.Paper>
          <p className="text-center text-sm font-semibold tracking-[0.2em] uppercase">Admobi</p>
          <p className="mt-1 text-center text-[11px] text-zinc-500">Payment receipt</p>
          <ReceiptPrinter.Rule />
          <div className="grid gap-1.5">
            <ReceiptPrinter.Row label="Date" value={payment?.paidAt ? formatDate(payment.paidAt) : "—"} />
            <ReceiptPrinter.Row label="Reference" value={payment?.reference ?? reference} />
            <ReceiptPrinter.Row
              label="Method"
              value={payment?.channel ? (PAYMENT_CHANNELS[payment.channel] ?? payment.channel.replace(/_/g, " ")) : "—"}
            />
            <ReceiptPrinter.Row label="Invoice" value={payment?.invoiceNumber ?? "—"} />
            <ReceiptPrinter.Row label="For" value={purpose} />
          </div>
          <ReceiptPrinter.Rule />
          <ReceiptPrinter.Row label="Total paid" value={amount} strong />
          <ReceiptPrinter.Rule />
          <p className="text-center text-[11px] text-zinc-500">
            {note}
          </p>
          <p className="mt-2 text-center text-[11px] text-zinc-500">Thank you</p>
        </ReceiptPrinter.Paper>
      </ReceiptPrinter.Output>
    </ReceiptPrinter.Root>
  )
}
