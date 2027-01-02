import { useEffect, useState } from "react"
import { useLocalSearchParams, useRouter } from "expo-router"
import { View } from "react-native"
import {
  Button,
  Card,
  Divided,
  EmptyState,
  InfoRow,
  LoadError,
  Notice,
  Pill,
  Row,
  Screen,
  Sheet,
  SkeletonInfoRows,
  SkeletonRows,
  Text,
  type,
  useUi,
} from "@workspace/mobile-ui"
import { exportFileName, type CustomerBillingDocumentDto, type InvoiceDto } from "@workspace/ops-contracts"
import { INVOICE_STATUS, billingDocumentStatus, exactKes, formatDate } from "@workspace/ops-contracts/billing-format"

import { DocumentSheet } from "@/components/wallet/document-sheet"
import { uiTone } from "@/lib/campaign-view"
import { usePlatformFlag } from "@/lib/flags"
import { useBillingDocuments, useInvoices } from "@/lib/use-analytics"
import { formatCampaignError, useDownloadFile } from "@/lib/use-campaigns"
import { useOrgPermissions } from "@/lib/use-org"

/** Paystack receipts and the quotes and invoices our team writes by hand, in one list. */
type Entry = { source: "receipt"; invoice: InvoiceDto } | { source: "document"; doc: CustomerBillingDocumentDto }

const issued = (e: Entry) => (e.source === "receipt" ? e.invoice.issuedOn : e.doc.issueDate)

export default function InvoicesScreen() {
  const ui = useUi()
  const router = useRouter()
  const { org, can, isLoading: orgLoading, failed: orgFailed, retry: retryOrg } = useOrgPermissions()
  const canRead = can("billing:read")
  const receipts = useInvoices({ enabled: canRead })
  const documents = useBillingDocuments({ enabled: canRead })
  const download = useDownloadFile()
  const payOnline = usePlatformFlag("invoice_payments")
  const [selected, setSelected] = useState<InvoiceDto | null>(null)
  // `?document=5` (the screen after Paystack) opens that one. Used once, so coming back doesn't repeat it.
  const { document } = useLocalSearchParams<{ document?: string }>()
  const [documentId, setDocumentId] = useState<number | null>(null)
  useEffect(() => {
    if (document === undefined) return
    setDocumentId(Number(document) || null)
    router.setParams({ document: undefined })
  }, [document, router])

  if (orgFailed) {
    return (
      <Screen>
        <LoadError message="We couldn't check your access." note="Your money is safe." onRetry={retryOrg} />
      </Screen>
    )
  }
  if (!orgLoading && !canRead) {
    return (
      <Screen>
        <Card>
          <EmptyState icon="lock" title="No billing access" detail="Ask your account owner for billing access." />
        </Card>
      </Screen>
    )
  }

  const invoices = receipts.data ?? []
  const docs = documents.data ?? []
  const entries: Entry[] = [
    ...invoices.map((invoice) => ({ source: "receipt" as const, invoice })),
    ...docs.map((doc) => ({ source: "document" as const, doc })),
  ].sort((a, b) => issued(b).localeCompare(issued(a)))

  // Money still owed: receipts by total, hand-written invoices by what's left to pay.
  const owed = (statuses: { receipt: string; doc: string[] }) =>
    invoices.filter((i) => i.status === statuses.receipt).reduce((t, i) => t + i.totalKes, 0) +
    docs.filter((d) => d.paymentState && statuses.doc.includes(d.paymentState)).reduce((t, d) => t + d.balanceKes, 0)
  const open = owed({ receipt: "issued", doc: ["unpaid", "part_paid"] })
  const overdue = owed({ receipt: "overdue", doc: ["overdue"] })
  const year = String(new Date().getFullYear())
  const paid =
    invoices.filter((i) => i.status === "paid" && (i.paidAt ?? i.issuedOn).startsWith(year)).reduce((t, i) => t + i.totalKes, 0) +
    docs.filter((d) => d.paymentState === "paid" && d.issueDate.startsWith(year)).reduce((t, d) => t + d.totalKes, 0)

  const error = receipts.error ?? documents.error
  const loading = receipts.isPending || documents.isPending
  const retry = () => {
    void receipts.refetch()
    void documents.refetch()
  }

  function save(e: Entry) {
    // The share sheet can't open over this one on iOS, so close it first.
    setSelected(null)
    setDocumentId(null)
    const file =
      e.source === "receipt"
        ? { path: `/v1/customer/finance/invoices/${e.invoice.id}/pdf`, filename: exportFileName("invoice", e.invoice.number, "pdf") }
        : {
            path: `/v1/customer/finance/documents/${e.doc.id}/pdf`,
            filename: exportFileName(e.doc.kind, e.doc.number.replaceAll("/", "-"), "pdf"),
          }
    setTimeout(() => download.mutate(file), 350)
  }

  const look = (e: Entry) =>
    e.source === "receipt"
      ? { number: e.invoice.number, total: e.invoice.totalKes, campaign: e.invoice.campaignName, status: INVOICE_STATUS[e.invoice.status] }
      : { number: e.doc.number, total: e.doc.totalKes, campaign: e.doc.campaignName, status: billingDocumentStatus(e.doc) }

  const current = selected ? look({ source: "receipt", invoice: selected }) : null
  // From the list, so it shows what a refresh brings.
  const openDoc = docs.find((d) => d.id === documentId)

  return (
    <>
      <Screen refreshing={receipts.isRefetching || documents.isRefetching} onRefresh={retry}>
        <Text style={{ ...type.body, color: ui.muted }}>
          Receipts for your top-ups, plus quotes and invoices from your account manager.
        </Text>
        {org && (!org.billingEmail || !org.taxPin) ? (
          <Notice
            tone="review"
            title="Add your billing details"
            detail="Invoices carry your billing email and KRA PIN."
            onPress={() => router.push("/settings/billing-details")}
          />
        ) : null}
        {error ? <LoadError message={formatCampaignError(error)} onRetry={retry} /> : null}
        {download.error ? <LoadError message={formatCampaignError(download.error)} /> : null}

        {entries.length > 0 ? (
          <Card flush>
            <Divided>
              <InfoRow label="Open" value={exactKes(open)} />
              <InfoRow label="Overdue" value={exactKes(overdue)} tone={overdue > 0 ? "bad" : undefined} />
              <InfoRow label="Paid this year" value={exactKes(paid)} />
            </Divided>
          </Card>
        ) : null}

        {loading && !error ? (
          <>
            <Card flush>
              <SkeletonInfoRows />
            </Card>
            <Card flush>
              <SkeletonRows end="amount" />
            </Card>
          </>
        ) : entries.length > 0 ? (
          <Card flush>
            <Divided>
              {entries.map((e) => {
                const l = look(e)
                return (
                  <Row
                    key={e.source === "receipt" ? `r${e.invoice.id}` : `d${e.doc.id}`}
                    icon={e.source === "document" && e.doc.kind === "quote" ? "edit-3" : "file-text"}
                    title={l.number}
                    detail={`${l.status.label} · ${formatDate(issued(e))}`}
                    detailTone={uiTone(l.status.tone)}
                    // Without "KES", so the number beside it stays on one line.
                    value={exactKes(l.total).replace("KES ", "")}
                    onPress={() => (e.source === "receipt" ? setSelected(e.invoice) : setDocumentId(e.doc.id))}
                  />
                )
              })}
            </Divided>
          </Card>
        ) : !error ? (
          <Card>
            <EmptyState icon="file-text" title="No invoices yet" detail="Each top-up gets a receipt here, along with anything your account manager sends." />
          </Card>
        ) : null}
      </Screen>

      {selected && current ? (
        <Sheet
          visible
          onClose={() => setSelected(null)}
          title={current.number}
          footer={<Button icon="download" label="Download PDF" onPress={() => save({ source: "receipt", invoice: selected })} />}
        >
          <View style={{ flexDirection: "row" }}>
            <Pill label={current.status.label} tone={uiTone(current.status.tone)} />
          </View>
          <Card flush>
            <Divided>
              <InfoRow label="Campaign" value={current.campaign ?? "All campaigns"} />
              <InfoRow label="Period" value={`${formatDate(selected.periodStart)} to ${formatDate(selected.periodEnd)}`} />
              <InfoRow label="Issued" value={formatDate(selected.issuedOn)} />
              <InfoRow label="Due" value={formatDate(selected.dueOn)} />
              <InfoRow label="Billing email" value={org?.billingEmail ?? "Not set"} />
              <InfoRow label="KRA PIN" value={org?.taxPin ?? "Not set"} />
            </Divided>
          </Card>
          <Card flush>
            <Divided>
              {selected.lines.map((line, i) => (
                <InfoRow key={`l${i}`} label={line.description} value={exactKes(line.amountKes)} />
              ))}
              <InfoRow label="Subtotal" value={exactKes(selected.subtotalKes)} />
              <InfoRow label="Tax" value={exactKes(selected.taxKes)} />
              <InfoRow label="Total" value={<Text style={{ ...type.amount, fontWeight: "800" }}>{exactKes(current.total)}</Text>} />
            </Divided>
          </Card>
          <Text style={{ ...type.meta, color: ui.muted }}>
            This is a statement of charges, not a tax invoice. Tax invoices follow once eTIMS is connected.
          </Text>
        </Sheet>
      ) : null}
      {openDoc ? (
        <DocumentSheet
          key={openDoc.id}
          doc={openDoc}
          payOnline={payOnline}
          canWrite={can("billing:write")}
          billingEmail={org?.billingEmail ?? null}
          taxPin={org?.taxPin ?? null}
          onClose={() => setDocumentId(null)}
          onDownload={() => save({ source: "document", doc: openDoc })}
        />
      ) : null}
    </>
  )
}
