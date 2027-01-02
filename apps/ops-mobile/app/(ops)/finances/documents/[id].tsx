import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { Button, Card, CardHeader, Divided, InfoRow, LoadError, Notice, Pill, Screen, Sheet, Text, radii, type as typeScale, useUi } from "@workspace/mobile-ui"
import {
  billingActions,
  exportFileName,
  formatDate,
  type BillingDocumentDto,
  type BillingStatusAction,
} from "@workspace/ops-contracts"
import { billingPillProps, documentPaymentLabel, exactKes, quoteAnswer } from "@workspace/ops-contracts/billing-format"
import { useLocalSearchParams, useRouter } from "expo-router"
import { useState } from "react"
import { View } from "react-native"

import { ListRow } from "@/components/app/list-row"
import { SkeletonDocument } from "@/components/app/skeleton"
import { PaymentSheet } from "@/components/billing/payment-sheet"
import { BillingTotalsCard } from "@/components/billing/totals-card"
import { billingKeys, billingTone } from "@/components/finances/documents-tab"
import { ApiErrorBanner } from "@/components/ui/api-error-banner"
import { sharePdf } from "@/lib/export-list"
import { formatOpsError } from "@/lib/format-error"
import { API_URL, useOpsClient } from "@/lib/ops-client"
import { usePageHeader } from "@/lib/page-header"

/** One quote or invoice: what it says, what has been paid, and what can be done with it now. */
export default function DocumentScreen() {
  const id = Number(useLocalSearchParams<{ id: string }>().id)
  const client = useOpsClient()
  const query = useQuery({ queryKey: billingKeys.one(id), queryFn: () => client.billingDocuments.get(id), enabled: id > 0 })
  usePageHeader(query.data?.number ?? "Document")
  if (query.data) return <Document doc={query.data} refreshing={query.isRefetching} onRefresh={() => void query.refetch()} />
  if (query.isPending && id > 0) return <SkeletonDocument />
  return (
    <Screen>
      <LoadError message={query.error ? formatOpsError(query.error, API_URL) : "That document doesn't exist."} onRetry={id > 0 ? () => void query.refetch() : undefined} />
    </Screen>
  )
}

function Document({ doc, refreshing, onRefresh }: { doc: BillingDocumentDto; refreshing: boolean; onRefresh: () => void }) {
  const ui = useUi()
  const client = useOpsClient()
  const router = useRouter()
  const queryClient = useQueryClient()
  const [asking, setAsking] = useState<"send" | "void" | null>(null)
  const [paying, setPaying] = useState(false)
  const can = billingActions(doc)
  const pill = billingPillProps(doc)
  const word = doc.kind === "quote" ? "quote" : "invoice"
  const answer = doc.kind === "quote" ? quoteAnswer(doc) : null
  const open = doc.kind === "invoice" && doc.status === "sent"

  const adopt = async (next: BillingDocumentDto) => {
    queryClient.setQueryData(billingKeys.one(next.id), next)
    await queryClient.invalidateQueries({ queryKey: billingKeys.all, exact: true })
  }
  const status = useMutation({
    mutationFn: (action: BillingStatusAction) => client.billingDocuments.changeStatus(doc.id, action),
    onSuccess: adopt,
    // A send that got no answer may still have gone, so show what the server has.
    onError: onRefresh,
    onSettled: () => setAsking(null),
  })
  const convert = useMutation({
    mutationFn: () => client.billingDocuments.convert(doc.id),
    onSuccess: async (invoice) => {
      queryClient.setQueryData(billingKeys.one(invoice.id), invoice)
      await queryClient.invalidateQueries({ queryKey: billingKeys.all })
      router.push(`/(ops)/finances/documents/${invoice.id}` as never)
    },
  })
  const share = useMutation({
    mutationFn: async () => sharePdf(await client.billingDocuments.pdf(doc.id), exportFileName(doc.kind, doc.number.replaceAll("/", "-"), "pdf"), doc.number),
  })
  const busy = status.isPending || convert.isPending
  const failed = status.error ?? convert.error ?? share.error
  const sent = status.data && status.variables === "send" ? status.data : null

  const footer = can.send ? (
    <>
      <Button label="Edit" kind="secondary" disabled={busy} onPress={() => router.push(`/(ops)/finances/documents/edit/${doc.id}` as never)} />
      <Button label={`Send ${word}`} style={{ flex: 1 }} disabled={busy} onPress={() => setAsking("send")} />
    </>
  ) : can.pay ? (
    <Button label="Record a payment" style={{ flex: 1 }} disabled={busy} onPress={() => setPaying(true)} />
  ) : can.answer ? (
    <>
      <Button sends label="Declined" kind="secondary" style={{ flex: 1 }} disabled={busy} onPress={() => status.mutate("decline")} />
      <Button sends label="Accepted" style={{ flex: 1 }} loading={status.isPending} disabled={busy} onPress={() => status.mutate("accept")} />
    </>
  ) : can.convert ? (
    <Button sends label="Make an invoice" style={{ flex: 1 }} loading={convert.isPending} onPress={() => convert.mutate()} />
  ) : undefined

  return (
    <>
      <Screen footer={footer} refreshing={refreshing} onRefresh={onRefresh}>
        {failed ? (
          <ApiErrorBanner
            message={formatOpsError(failed, API_URL)}
            onDismiss={() => {
              status.reset()
              convert.reset()
              share.reset()
            }}
          />
        ) : null}
        {sent ? (
          sent.emailError ? (
            <Notice tone="review" icon="alert-circle" title="Sent, but the email didn't go" detail={sent.emailError} />
          ) : (
            <Notice tone="good" icon="check" title={sent.emailedTo ? `Emailed to ${sent.emailedTo}` : "Marked as sent"} detail={sent.emailedTo ? "With the PDF attached." : undefined} />
          )
        ) : null}

        <View style={{ backgroundColor: ui.money, borderRadius: radii.card, padding: 16, gap: 6 }}>
          <Text style={{ ...typeScale.meta, fontWeight: "600", color: ui.onMoneyMuted }}>{doc.overpaidKes ? "Overpaid by" : open ? "Still to pay" : "Total"}</Text>
          <Text style={{ ...typeScale.title, color: ui.onMoney }} numberOfLines={1} adjustsFontSizeToFit>
            {exactKes(doc.overpaidKes || (open ? doc.balanceKes : doc.totalKes))}
          </Text>
          <Text style={{ ...typeScale.meta, color: ui.onMoneyMuted }}>
            {`${doc.kind === "quote" ? "Valid until" : "Due"} ${formatDate(doc.dueDate)}${doc.paidKes > 0 ? ` · ${exactKes(doc.paidKes)} of ${exactKes(doc.totalKes)} paid` : ""}`}
          </Text>
        </View>
        <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
          <View style={{ flex: 1 }}>
            <Pill label={pill.label} tone={billingTone(pill.tone)} />
          </View>
          <Button size="medium" kind="secondary" icon="share" label="Share PDF" loading={share.isPending} onPress={() => share.mutate()} />
        </View>

        {doc.overpaidKes ? (
          <Notice
            tone="review"
            title="More came in than was owed"
            detail="To send an online payment back, refund it in the Paystack dashboard. It then comes off here by itself."
          />
        ) : null}
        {answer ? (
          <Card style={{ gap: 4 }}>
            <Text style={typeScale.row}>{answer}</Text>
            {doc.status === "declined" ? (
              <Text style={{ ...typeScale.body, color: ui.muted }}>{doc.declineReason ? `Reason: ${doc.declineReason}` : "No reason given."}</Text>
            ) : null}
          </Card>
        ) : null}

        <Card flush>
          <Divided>
            <InfoRow label="Customer" value={doc.customer.name} />
            {doc.orgName ? <InfoRow label="Advertiser" value={doc.orgName} /> : null}
            {doc.campaignName ? <InfoRow label="Campaign" value={doc.campaignName} /> : null}
            {doc.customer.contact ? <InfoRow label="Contact" value={doc.customer.contact} /> : null}
            <InfoRow label="Email" value={doc.customer.email || "None"} />
            {doc.customer.phone ? <InfoRow label="Phone" value={doc.customer.phone} /> : null}
            {doc.customer.taxPin ? <InfoRow label="KRA PIN" value={doc.customer.taxPin} /> : null}
            <InfoRow label="Issued" value={formatDate(doc.issueDate)} />
            {doc.reference ? <InfoRow label="Reference" value={doc.reference} /> : null}
          </Divided>
        </Card>

        <BillingTotalsCard doc={doc} />

        {doc.kind === "invoice" && doc.status !== "draft" ? (
          <Card flush>
            <CardHeader title="Payments" />
            {doc.payments.length ? (
              <Divided>
                {doc.payments.map((payment) => (
                  <ListRow
                    key={payment.id}
                    title={documentPaymentLabel(payment)}
                    subtitle={[formatDate(payment.paidOn), payment.reference, payment.note].filter(Boolean).join(" · ")}
                    subtitleLines={4}
                    amount={exactKes(payment.amountKes)}
                  />
                ))}
              </Divided>
            ) : (
              <Text style={{ ...typeScale.body, color: ui.muted, paddingHorizontal: 14, paddingBottom: 14 }}>None recorded yet.</Text>
            )}
          </Card>
        ) : null}

        {(
          [
            ["Note", doc.note],
            ["How to pay", doc.paymentInstructions],
            ["Terms", doc.terms],
          ] as const
        ).map(([label, text]) =>
          text ? (
            <Card key={label} style={{ gap: 4 }}>
              <Text style={{ ...typeScale.meta, fontWeight: "600", color: ui.muted }}>{label}</Text>
              <Text style={typeScale.body}>{text}</Text>
            </Card>
          ) : null,
        )}

        {doc.convertedInvoiceId ? (
          <Button kind="secondary" label="See the invoice" onPress={() => router.push(`/(ops)/finances/documents/${doc.convertedInvoiceId}` as never)} />
        ) : can.convert && can.answer ? (
          <Button sends kind="secondary" label="Make an invoice" loading={convert.isPending} disabled={busy} onPress={() => convert.mutate()} />
        ) : null}
        {can.void ? <Button kind="text" label={`Void this ${word}`} disabled={busy} onPress={() => setAsking("void")} /> : null}
        {doc.status !== "draft" && doc.status !== "void" ? (
          <Text style={{ ...typeScale.meta, color: ui.muted }}>Once sent it can&rsquo;t be edited. Void it and write a new one to change something.</Text>
        ) : null}
      </Screen>

      <Sheet
        visible={asking !== null}
        onClose={() => !busy && setAsking(null)}
        title={asking === "void" ? `Void ${doc.number}?` : `Send ${doc.number}?`}
        footer={
          <>
            <Button
              sends
              label={asking === "void" ? `Void this ${word}` : `Send ${word}`}
              kind={asking === "void" ? "danger" : "primary"}
              loading={status.isPending}
              onPress={() => asking && status.mutate(asking)}
            />
            <Button label="Cancel" kind="text" disabled={busy} onPress={() => setAsking(null)} />
          </>
        }
      >
        <Text style={typeScale.body}>
          {asking === "void"
            ? "This can't be undone. The number stays used, and the PDF will show VOID."
            : `It can't be edited after this. ${doc.orgName ? `Everyone at ${doc.orgName} who can see Billing will see it.` : "It isn't linked to an advertiser, so no advertiser will see it."} ${
                doc.customer.email ? `The PDF will be emailed to ${doc.customer.email}.` : "There's no email address on it, so nothing will be emailed."
              }`}
        </Text>
      </Sheet>
      <PaymentSheet visible={paying} doc={doc} onClose={() => setPaying(false)} onRecorded={adopt} onUnsure={onRefresh} />
    </>
  )
}
