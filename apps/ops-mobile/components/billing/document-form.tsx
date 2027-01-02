import { useMutation, useQueryClient } from "@tanstack/react-query"
import { Button, Card, Divided, Row, Screen, Segmented, Text, TourTarget, type as typeScale, useUi, ShowAmounts } from "@workspace/mobile-ui"
import {
  billingDocumentInputSchema,
  computeBillingTotals,
  formatKes,
  type BillingDocumentInput,
  type BillingDocumentOptionsDto,
} from "@workspace/ops-contracts"
import { useRouter } from "expo-router"
import { Children, useState, type ReactNode } from "react"
import { View, type TextInputProps } from "react-native"

import { SectionLabel } from "@/components/app/section-label"
import { DocumentPreview } from "@/components/billing/document-preview"
import { LineSheet } from "@/components/billing/line-sheet"
import { BillingTotalsRows, lineDetail } from "@/components/billing/totals-card"
import { billingKeys } from "@/components/finances/documents-tab"
import { PickerField } from "@/components/finances/picker-field"
import { Field, Label } from "@/components/ui"
import { ApiErrorBanner } from "@/components/ui/api-error-banner"
import { DateField } from "@/components/ui/date-field"
import { formatOpsError, formatSendError } from "@/lib/format-error"
import { API_URL, useOpsClient } from "@/lib/ops-client"
import { useLeaveGuard } from "@/lib/use-leave-guard"

const NONE = "none"
const EMPTY_LINE = { description: "", unit: "", quantity: 1, unitPriceKes: 0, taxable: true }
/** What was typed as a number, or NaN, which the schema turns away. */
const typedNumber = (text: string) => (text.trim() === "" ? 0 : Number(text.replace(/[,\s]/g, "")))

/** Two short fields side by side. */
function Pair({ children }: { children: ReactNode }) {
  return (
    <View style={{ flexDirection: "row", gap: 10 }}>
      {Children.map(children, (child) => (
        <View style={{ flex: 1 }}>{child}</View>
      ))}
    </View>
  )
}

export function DocumentForm({ id, options, initial }: { id: number | null; options: BillingDocumentOptionsDto; initial: BillingDocumentInput }) {
  const ui = useUi()
  const client = useOpsClient()
  const router = useRouter()
  const queryClient = useQueryClient()
  // A new document has no items yet rather than one blank one to fill in or delete.
  const [doc, setDoc] = useState<BillingDocumentInput>(() => (id === null ? { ...initial, lines: [] } : initial))
  // Kept as typed, so "16." isn't tidied up mid-word.
  const [numbers, setNumbers] = useState({ discountPct: String(initial.discountPct || ""), taxPct: String(initial.taxPct || ""), feeKes: String(initial.feeKes || "") })
  const [prospect, setProspect] = useState(id !== null && initial.orgId === null)
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [line, setLine] = useState<number | null>(null)
  const [touched, setTouched] = useState(false)
  const [previewing, setPreviewing] = useState(false)

  const set = (change: Partial<BillingDocumentInput>) => {
    setTouched(true)
    setDoc((now) => ({ ...now, ...change }))
  }
  const setCustomer = (change: Partial<BillingDocumentInput["customer"]>) => {
    setTouched(true)
    setDoc((now) => ({ ...now, customer: { ...now.customer, ...change } }))
  }

  const allowLeaving = useLeaveGuard(touched)

  const save = useMutation({
    mutationFn: (input: BillingDocumentInput) => (id === null ? client.billingDocuments.create(input) : client.billingDocuments.update(id, input)),
    onSuccess: (saved) => {
      allowLeaving()
      queryClient.setQueryData(billingKeys.one(saved.id), saved)
      void queryClient.invalidateQueries({ queryKey: billingKeys.all, exact: true })
      if (id === null) router.replace(`/(ops)/finances/documents/${saved.id}` as never)
      else router.back()
    },
    onError: () => queryClient.invalidateQueries({ queryKey: billingKeys.all }),
  })
  const submit = () => {
    const parsed = billingDocumentInputSchema.safeParse(doc)
    if (parsed.success) {
      setErrors({})
      save.mutate(parsed.data)
    } else setErrors(Object.fromEntries(parsed.error.issues.map((issue) => [issue.path.join("."), issue.message]).reverse()))
  }

  const isQuote = doc.kind === "quote"
  const org = options.orgs.find((item) => item.id === doc.orgId)
  const busy = save.isPending
  const totals = { ...doc, discountPct: doc.discountPct || 0, taxPct: doc.taxPct || 0, feeKes: doc.feeKes || 0 }
  const lineError = Object.entries(errors).find(([path]) => path.startsWith("lines"))?.[1]
  const count = Object.keys(errors).length

  const field = (label: string, key: string, value: string, onChangeText: (text: string) => void, props: TextInputProps = {}): ReactNode => (
    <View>
      <Label>{label}</Label>
      <Field value={value} onChangeText={onChangeText} accessibilityLabel={label} error={!!errors[key]} editable={!busy} autoCapitalize="sentences" {...props} />
      {errors[key] ? <Text style={{ ...typeScale.meta, color: ui.bad, marginTop: 4 }}>{errors[key]}</Text> : null}
    </View>
  )
  const number = (label: string, key: "discountPct" | "taxPct" | "feeKes", placeholder = "0") =>
    field(
      label,
      key,
      numbers[key],
      (text) => {
        setNumbers((now) => ({ ...now, [key]: text }))
        set({ [key]: typedNumber(text) })
      },
      { keyboardType: "decimal-pad", placeholder },
    )

  return (
    <ShowAmounts>
      <Screen
        footer={
          <>
            <View style={{ flex: 1 }}>
              <Text style={{ ...typeScale.meta, color: count ? ui.bad : ui.muted }}>{count ? `${count} thing${count === 1 ? "" : "s"} to fix` : "Total"}</Text>
              <Text style={{ ...typeScale.card, color: ui.moneyText }}>{formatKes(computeBillingTotals(totals).totalKes)}</Text>
            </View>
            <TourTarget id="document-save">
              <Button sends label="Save draft" loading={busy} disabled={id !== null && !touched} onPress={submit} />
            </TourTarget>
          </>
        }
      >
        {save.error ? <ApiErrorBanner message={id === null ? formatSendError(save.error, API_URL) : formatOpsError(save.error, API_URL)} onDismiss={() => save.reset()} /> : null}
        {id === null ? (
          <TourTarget id="document-kind">
            <Segmented
              options={[
                { value: "invoice", label: "Invoice" },
                { value: "quote", label: "Quote" },
              ]}
              value={doc.kind}
              onChange={(kind) => {
                // The usual terms change with the kind, unless they've been rewritten.
                const usual = doc.terms === options.defaults.invoiceTerms || doc.terms === options.defaults.quoteTerms
                set({ kind, ...(usual ? { terms: kind === "quote" ? options.defaults.quoteTerms : options.defaults.invoiceTerms } : {}) })
              }}
            />
          </TourTarget>
        ) : null}

        <SectionLabel title="Customer" />
        <Segmented
          options={[
            { value: "org", label: "An advertiser" },
            { value: "prospect", label: "Someone new" },
          ]}
          value={prospect ? "prospect" : "org"}
          onChange={(next) => {
            setProspect(next === "prospect")
            set({ orgId: null, campaignId: null })
          }}
        />
        {prospect ? null : (
          <>
            <PickerField
              label="Advertiser"
              placeholder="Choose an advertiser"
              options={options.orgs.map((item) => ({ value: String(item.id), label: item.name }))}
              value={doc.orgId === null ? "" : String(doc.orgId)}
              onSelect={(value) => {
                const picked = options.orgs.find((item) => String(item.id) === value)
                if (!picked) return
                set({ orgId: picked.id, campaignId: null, customer: { ...doc.customer, name: picked.name, email: picked.billingEmail ?? "", taxPin: picked.taxPin ?? "" } })
              }}
              disabled={busy}
            />
            {doc.orgId === null ? <Text style={{ ...typeScale.meta, color: ui.muted }}>Until you choose one, no advertiser will see it.</Text> : null}
            {org?.campaigns.length ? (
              <PickerField
                label="Campaign (optional)"
                title="Campaign"
                placeholder="None"
                options={[{ value: NONE, label: "None" }, ...org.campaigns.map((item) => ({ value: String(item.id), label: item.name }))]}
                value={doc.campaignId === null ? NONE : String(doc.campaignId)}
                onSelect={(value) => set({ campaignId: value === NONE ? null : Number(value) })}
                disabled={busy}
              />
            ) : null}
          </>
        )}
        {field("Name on the document", "customer.name", doc.customer.name, (name) => setCustomer({ name }), { autoCapitalize: "words" })}
        {field("Email (optional)", "customer.email", doc.customer.email, (email) => setCustomer({ email }), { keyboardType: "email-address", autoCapitalize: "none", autoCorrect: false })}
        <Pair>
          {field("Contact (optional)", "customer.contact", doc.customer.contact, (contact) => setCustomer({ contact }), { autoCapitalize: "words" })}
          {field("Phone (optional)", "customer.phone", doc.customer.phone, (phone) => setCustomer({ phone }), { keyboardType: "phone-pad" })}
        </Pair>
        {field("KRA PIN (optional)", "customer.taxPin", doc.customer.taxPin, (taxPin) => setCustomer({ taxPin }), { autoCapitalize: "characters", autoCorrect: false })}
        {field("Address (optional)", "customer.address", doc.customer.address, (address) => setCustomer({ address }), { multiline: true, style: { minHeight: 76 } })}

        <SectionLabel title="Dates" />
        <Pair>
          <DateField label="Issued" value={doc.issueDate} onChange={(issueDate) => set({ issueDate, ...(doc.dueDate < issueDate ? { dueDate: issueDate } : {}) })} disabled={busy} />
          <DateField label={isQuote ? "Valid until" : "Due"} value={doc.dueDate} min={doc.issueDate} error={errors.dueDate} onChange={(dueDate) => set({ dueDate })} disabled={busy} />
        </Pair>
        {field("Purchase order or reference (optional)", "reference", doc.reference, (reference) => set({ reference }), { placeholder: "PO-1042", autoCapitalize: "characters" })}

        <SectionLabel title="Items" />
        {doc.lines.length ? (
          <Card flush>
            <Divided>
              {doc.lines.map((item, i) => (
                <Row key={i} title={item.description || "No description yet"} detail={lineDetail(item)} value={formatKes(item.quantity * item.unitPriceKes)} onPress={() => setLine(i)} />
              ))}
            </Divided>
          </Card>
        ) : null}
        {lineError ? <Text style={{ ...typeScale.meta, color: ui.bad }}>{lineError}</Text> : null}
        <Button size="medium" kind="secondary" icon="plus" label="Add an item" disabled={busy} onPress={() => setLine(doc.lines.length)} />

        <SectionLabel title="Totals" />
        <Pair>
          {number("Discount %", "discountPct")}
          {number("Tax %", "taxPct", "VAT is 16")}
        </Pair>
        <Pair>
          {field("Extra fee (optional)", "feeLabel", doc.feeLabel, (feeLabel) => set({ feeLabel }), { placeholder: "Production" })}
          {number("Fee in KES", "feeKes")}
        </Pair>
        <Card flush>
          <BillingTotalsRows doc={totals} />
        </Card>
        <Button size="medium" kind="secondary" icon="eye" label="Preview the PDF" disabled={busy} onPress={() => setPreviewing(true)} />

        <SectionLabel title="Notes and terms" />
        {field("Note to the customer", "note", doc.note, (note) => set({ note }), { multiline: true })}
        {field("How to pay", "paymentInstructions", doc.paymentInstructions, (paymentInstructions) => set({ paymentInstructions }), { multiline: true })}
        {field("Terms", "terms", doc.terms, (terms) => set({ terms }), { multiline: true })}
      </Screen>
      {previewing ? <DocumentPreview id={id} input={doc} onClose={() => setPreviewing(false)} /> : null}
      <LineSheet
        key={line ?? "closed"}
        visible={line !== null}
        line={line === null ? EMPTY_LINE : (doc.lines[line] ?? EMPTY_LINE)}
        isNew={line !== null && line >= doc.lines.length}
        onClose={() => setLine(null)}
        onSave={(next) => {
          set({ lines: line! < doc.lines.length ? doc.lines.map((item, i) => (i === line ? next : item)) : [...doc.lines, next] })
          setLine(null)
        }}
        onDuplicate={() => {
          set({ lines: doc.lines.flatMap((item, i) => (i === line ? [item, { ...item }] : [item])) })
          setLine(null)
        }}
        onMoveUp={
          line !== null && line > 0 && line < doc.lines.length
            ? () => {
                const next = [...doc.lines]
                ;[next[line - 1], next[line]] = [next[line]!, next[line - 1]!]
                set({ lines: next })
                setLine(null)
              }
            : undefined
        }
        onRemove={() => {
          set({ lines: doc.lines.filter((_, i) => i !== line) })
          setLine(null)
        }}
      />
    </ShowAmounts>
  )
}
