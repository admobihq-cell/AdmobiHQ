"use client"

import { useRef, useState } from "react"
import { Check, FileDown } from "lucide-react"
import { customerDocumentActions, exportFileName, type CustomerBillingDocumentDto } from "@workspace/ops-contracts"
import { billingDocumentStatus, customerDocumentNotes, documentProblem, exactKes, formatDate } from "@workspace/ops-contracts/billing-format"

import { BlockableButton, useBlockedReason } from "@workspace/ui/components/account-restriction"
import { Button } from "@workspace/ui/components/button"
import { InsightNote } from "@workspace/ui/components/dashboard/notes"
import { StatusPill } from "@workspace/ui/components/dashboard/status-pill"
import { Label } from "@workspace/ui/components/label"
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@workspace/ui/components/sheet"
import { Textarea } from "@workspace/ui/components/textarea"
import { useDownloadPdf } from "@/lib/use-campaigns"
import { useDocumentActions } from "@/lib/use-payments"

/** A quote or invoice from the account manager: what it says, where it stands, and paying or answering it. */
export function DocumentSheet({
  doc,
  payOnline,
  canWrite,
  onClose,
}: {
  doc: CustomerBillingDocumentDto | null
  /** The `invoice_payments` flag. */
  payOnline: boolean
  canWrite: boolean
  onClose: () => void
}) {
  // Nothing in the sheet opened it, so it has to be told where a keyboard goes back to.
  const openedFrom = useRef<HTMLElement | null>(null)
  return (
    <Sheet open={doc !== null} onOpenChange={(open) => !open && onClose()}>
      <SheetContent
        floating
        className="sm:max-w-lg"
        onOpenAutoFocus={(event) => {
          openedFrom.current = document.activeElement as HTMLElement | null
          // Not the first button: that is Pay, and the Enter that opened the sheet could press it too.
          event.preventDefault()
          ;(event.currentTarget as HTMLElement).focus()
        }}
        onCloseAutoFocus={(event) => {
          event.preventDefault()
          openedFrom.current?.focus()
        }}
      >
        {doc ? <DocumentBody key={doc.id} doc={doc} payOnline={payOnline} canWrite={canWrite} /> : null}
      </SheetContent>
    </Sheet>
  )
}

/** For the question before a final answer. On the submit button, the Enter that opened the step would press it too. */
const focusOnMount = (element: HTMLElement | null) => element?.focus()

function DocumentBody({ doc, payOnline, canWrite }: { doc: CustomerBillingDocumentDto; payOnline: boolean; canWrite: boolean }) {
  const download = useDownloadPdf()
  const actions = useDocumentActions(doc.id)
  const [answering, setAnswering] = useState<"accepted" | "declined" | null>(null)
  const [reason, setReason] = useState("")
  const [answered, setAnswered] = useState("")

  const isQuote = doc.kind === "quote"
  const can = customerDocumentActions(doc)
  const canPay = can.pay && payOnline && canWrite
  const canAnswer = can.answer && canWrite
  const blocked = useBlockedReason() !== null
  const pill = billingDocumentStatus(doc)
  const notes = customerDocumentNotes(doc, payOnline)

  const facts = [
    { label: "Issued", value: formatDate(doc.issueDate) },
    { label: isQuote ? "Valid until" : "Due", value: formatDate(doc.dueDate) },
    { label: "Campaign", value: doc.campaignName ?? "None" },
  ]
  const figures = [
    { label: "Total", value: doc.totalKes, strong: isQuote },
    ...(isQuote
      ? []
      : [
          { label: "Paid", value: doc.paidKes, strong: false },
          ...(doc.status === "void"
            ? []
            : doc.overpaidKes
              ? [{ label: "Overpaid by", value: doc.overpaidKes, strong: true }]
              : [{ label: "Left to pay", value: doc.balanceKes, strong: true }]),
        ]),
  ]

  return (
    <>
      <SheetHeader className="border-b px-5 pt-5 pb-4">
        <SheetTitle className="flex flex-wrap items-center gap-2 pr-8">
          {isQuote ? "Quote" : "Invoice"} {doc.number}
          <StatusPill tone={pill.tone}>{pill.label}</StatusPill>
        </SheetTitle>
        <SheetDescription>From your account manager</SheetDescription>
      </SheetHeader>

      <div className="grid min-h-0 flex-1 content-start gap-4 overflow-y-auto px-5 py-5">
        <dl className="grid grid-cols-2 gap-3 rounded-md border bg-muted/20 p-3 text-sm">
          {facts.map((fact) => (
            <div key={fact.label} className="min-w-0 last:col-span-2">
              <dt className="text-xs text-muted-foreground">{fact.label}</dt>
              <dd className="font-medium wrap-anywhere">{fact.value}</dd>
            </div>
          ))}
        </dl>

        <dl className="grid gap-2 text-sm tabular-nums">
          {figures.map((figure) => (
            <div key={figure.label} className={figure.strong ? "flex justify-between gap-3 border-t pt-2 font-semibold" : "flex justify-between gap-3"}>
              <dt className={figure.strong ? undefined : "text-muted-foreground"}>{figure.label}</dt>
              <dd className="text-right">{exactKes(figure.value)}</dd>
            </div>
          ))}
        </dl>

        {notes.map((note) => (
          <InsightNote key={note} className="text-sm wrap-anywhere">
            {note}
          </InsightNote>
        ))}
        {doc.status === "declined" && doc.declineReason ? (
          <p className="text-sm wrap-anywhere whitespace-pre-wrap">
            <span className="text-muted-foreground">Reason given: </span>
            {doc.declineReason}
          </p>
        ) : null}

        <p role="status" className="sr-only">
          {answered}
        </p>
        {actions.error ? (
          <p role="alert" className="rounded-lg border bg-muted/50 px-3 py-2.5 text-sm wrap-anywhere">
            {documentProblem(actions.error, doc.kind, actions.check)}
          </p>
        ) : null}

        {canPay ? (
          <div className="grid gap-2">
            <BlockableButton
              size="lg"
              className="h-auto min-h-10 whitespace-normal tabular-nums"
              disabled={actions.busy}
              loading={actions.paying}
              loadingText="Opening Paystack…"
              onClick={() => actions.pay(can.payKes)}
            >
              Pay {exactKes(can.payKes)}
            </BlockableButton>
            <p className="text-xs text-muted-foreground">
              Paystack&apos;s secure page opens next. Pay by M-Pesa or card. M-Pesa caps each payment; use a card for large amounts.
            </p>
          </div>
        ) : null}

        {canAnswer && answering === null ? (
          <div className="grid grid-cols-2 gap-2">
            <Button size="lg" variant="outline" className="h-10" disabled={actions.busy} onClick={() => setAnswering("declined")}>
              Decline
            </Button>
            <BlockableButton size="lg" className="h-10" disabled={actions.busy} onClick={() => setAnswering("accepted")}>
              Accept
            </BlockableButton>
          </div>
        ) : null}

        {canAnswer && answering !== null ? (
          <form
            className="grid gap-3 rounded-lg border p-3"
            onSubmit={(event) => {
              event.preventDefault()
              const done = () => {
                setAnswering(null)
                setAnswered(answering === "accepted" ? "Quote accepted." : "Quote declined.")
              }
              if (answering === "accepted") actions.answer({ decision: "accepted" }, done)
              else actions.answer({ decision: "declined", reason: reason.trim() || undefined }, done)
            }}
          >
            {answering === "accepted" ? (
              <p ref={focusOnMount} tabIndex={-1} className="text-sm outline-none">
                Accept this quote for {exactKes(doc.totalKes)}? We&apos;ll send you an invoice. You can&apos;t change your answer
                here afterwards.
              </p>
            ) : (
              <div className="grid gap-2">
                <p ref={focusOnMount} tabIndex={-1} className="text-sm outline-none">
                  Decline this quote? You can&apos;t change your answer here afterwards.
                </p>
                <Label htmlFor="decline-reason">Reason (optional)</Label>
                <Textarea
                  id="decline-reason"
                  value={reason}
                  maxLength={1000}
                  disabled={actions.answering}
                  onChange={(event) => setReason(event.target.value)}
                />
              </div>
            )}
            <div className="grid grid-cols-2 gap-2">
              <Button type="button" variant="outline" className="h-10" disabled={actions.busy} onClick={() => setAnswering(null)}>
                Back
              </Button>
              <Button
                type="submit"
                className="h-10"
                disabled={actions.busy || (blocked && answering === "accepted")}
                loading={actions.answering}
                loadingText="Sending…"
              >
                {answering === "accepted" ? <Check aria-hidden /> : null}
                {answering === "accepted" ? "Accept quote" : "Decline quote"}
              </Button>
            </div>
          </form>
        ) : null}

        <Button
          variant="outline"
          loading={download.isPending}
          loadingText="Preparing…"
          onClick={() =>
            download.mutate({
              path: `/v1/customer/finance/documents/${doc.id}/pdf`,
              filename: exportFileName(doc.kind, doc.number.replaceAll("/", "-"), "pdf"),
            })
          }
        >
          <FileDown aria-hidden />
          Download PDF
        </Button>
      </div>
    </>
  )
}
