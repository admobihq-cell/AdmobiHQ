import { useRouter } from "expo-router"
import { useRef, useState } from "react"
import { View } from "react-native"
import {
  Button,
  Card,
  Divided,
  InfoRow,
  Notice,
  Pill,
  Sheet,
  Text,
  type,
  useUi,
  BlockableButton,
  useBlockedReason,
} from "@workspace/mobile-ui"
import { customerDocumentActions, type CustomerBillingDocumentDto } from "@workspace/ops-contracts"
import { billingDocumentStatus, customerDocumentNotes, documentProblem, exactKes, formatDate } from "@workspace/ops-contracts/billing-format"

import { Field } from "@/components/ui/field"
import { uiTone } from "@/lib/campaign-view"
import { openCheckout, useDocumentActions } from "@/lib/payments"

/** A quick second tap on Accept or Decline lands on the button that replaces it, and that answer is final. */
const DOUBLE_TAP_MS = 500

/** A quote or invoice from the account manager: where it stands, and paying or answering it. Mount it with the document's id as `key`. */
export function DocumentSheet({
  doc,
  payOnline,
  canWrite,
  billingEmail,
  taxPin,
  onClose,
  onDownload,
}: {
  doc: CustomerBillingDocumentDto
  /** The `invoice_payments` flag. */
  payOnline: boolean
  canWrite: boolean
  billingEmail: string | null
  taxPin: string | null
  onClose: () => void
  onDownload: () => void
}) {
  const ui = useUi()
  const router = useRouter()
  const [answering, setAnswering] = useState<"accepted" | "declined" | null>(null)
  const [reason, setReason] = useState("")
  const actions = useDocumentActions(doc, (start) => {
    onClose()
    void openCheckout(router, start, { invoice: doc.number })
  })

  const isQuote = doc.kind === "quote"
  const can = customerDocumentActions(doc)
  const canPay = can.pay && payOnline && canWrite
  const canAnswer = can.answer && canWrite
  const blocked = useBlockedReason() !== null
  const step = canAnswer ? answering : null
  const status = billingDocumentStatus(doc)
  const done = () => setAnswering(null)
  const stepOpenedAt = useRef(0)
  function openStep(next: "accepted" | "declined") {
    stepOpenedAt.current = Date.now()
    setAnswering(next)
  }
  const doubleTap = () => Date.now() - stepOpenedAt.current < DOUBLE_TAP_MS

  const save = <Button kind={canPay || canAnswer ? "text" : "primary"} icon="download" label="Download PDF" onPress={onDownload} />
  const footer =
    step !== null ? (
      <>
        <Button
          label={step === "accepted" ? "Accept quote" : "Decline quote"}
          disabled={actions.busy || (step === "accepted" && blocked)}
          loading={actions.answering}
          onPress={() => {
            if (doubleTap()) return
            actions.answer(step === "accepted" ? { decision: "accepted" } : { decision: "declined", reason: reason.trim() || undefined }, done)
          }}
        />
        <Button kind="text" label="Back" disabled={actions.busy} onPress={done} />
      </>
    ) : canAnswer ? (
      <>
        <View style={{ flexDirection: "row", gap: 8 }}>
          <Button kind="secondary" label="Decline" style={{ flex: 1 }} disabled={actions.busy} onPress={() => openStep("declined")} />
          <BlockableButton label="Accept" style={{ flex: 1 }} disabled={actions.busy} onPress={() => openStep("accepted")} />
        </View>
        {save}
      </>
    ) : (
      <>
        {canPay ? (
          <BlockableButton
            label={`Pay ${exactKes(can.payKes)}`}
            accessibilityHint="Opens Paystack's secure page"
            disabled={actions.busy}
            loading={actions.paying}
            onPress={() => actions.pay(can.payKes)}
          />
        ) : null}
        {save}
      </>
    )

  return (
    <Sheet visible onClose={onClose} title={doc.number} footer={footer}>
      {actions.error ? (
        <View accessibilityLiveRegion="assertive" accessibilityRole="alert">
          <Notice tone="review" title={documentProblem(actions.error, doc.kind, actions.check)} />
        </View>
      ) : null}

      {step !== null ? (
        <>
          <Text style={type.body}>
            {step === "accepted"
              ? `Accept this quote for ${exactKes(doc.totalKes)}? We'll send you an invoice. You can't change your answer here afterwards.`
              : "Decline this quote? You can't change your answer here afterwards."}
          </Text>
          {step === "declined" ? (
            <Field label="Reason (optional)" value={reason} onChangeText={setReason} maxLength={1000} multiline editable={!actions.answering} />
          ) : null}
        </>
      ) : (
        <>
          <View style={{ flexDirection: "row" }}>
            <Pill label={status.label} tone={uiTone(status.tone)} />
          </View>
          {customerDocumentNotes(doc, payOnline).map((note) => (
            <Text key={note} style={type.body}>
              {note}
            </Text>
          ))}
          {doc.status === "declined" && doc.declineReason ? (
            <Text style={{ ...type.body, color: ui.muted }}>{`Reason given: ${doc.declineReason}`}</Text>
          ) : null}
          <Card flush>
            <Divided>
              <InfoRow label="Total" value={exactKes(doc.totalKes)} />
              {isQuote ? null : <InfoRow label="Paid" value={exactKes(doc.paidKes)} />}
              {isQuote || doc.status === "void" ? null : doc.overpaidKes ? (
                <InfoRow label="Overpaid by" value={exactKes(doc.overpaidKes)} tone="review" />
              ) : (
                <InfoRow label="Left to pay" value={exactKes(doc.balanceKes)} />
              )}
            </Divided>
          </Card>
          <Card flush>
            <Divided>
              <InfoRow label="Campaign" value={doc.campaignName ?? "None"} />
              <InfoRow label="Issued" value={formatDate(doc.issueDate)} />
              <InfoRow label={isQuote ? "Valid until" : "Due"} value={formatDate(doc.dueDate)} />
              <InfoRow label="Billing email" value={billingEmail ?? "Not set"} />
              <InfoRow label="KRA PIN" value={taxPin ?? "Not set"} />
            </Divided>
          </Card>
          {canPay ? (
            <Text style={{ ...type.meta, color: ui.muted }}>
              Pay with M-Pesa or card on Paystack&apos;s secure page. M-Pesa caps each payment, so use a card for large amounts.
            </Text>
          ) : null}
        </>
      )}
    </Sheet>
  )
}
