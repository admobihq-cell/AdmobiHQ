"use client"

import { useState } from "react"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { toast } from "sonner"
import {
  changedFields,
  changedPaymentFields,
  COMPANY_FIELD_LABEL,
  companySchema,
  payToLines,
  type CompanyDetails,
  type CompanyDto,
  type CompanyField,
} from "@workspace/ops-contracts"

import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@workspace/ui/components/alert-dialog"
import { Button } from "@workspace/ui/components/button"
import { Card } from "@workspace/ui/components/card"
import { AlertStrip } from "@workspace/ui/components/dashboard/notes"
import { Input } from "@workspace/ui/components/input"
import { Label } from "@workspace/ui/components/label"
import { Skeleton } from "@workspace/ui/components/skeleton"
import { Textarea } from "@workspace/ui/components/textarea"

import { LastChanged } from "@/components/settings/last-changed"
import { useOpsClient } from "@/lib/ops-client"

const COMPANY_KEY = ["ops-company"]
const messageOf = (error: unknown) => (error instanceof Error ? error.message : "Something went wrong. Try again.")

type Group = { title: string; about: string; fields: CompanyField[] }
const GROUPS: Group[] = [
  {
    title: "Company details",
    about: "Printed at the top of invoices, quotes, statements and the media kit.",
    fields: ["name", "taxPin", "contactPerson", "city", "email", "phone", "website"],
  },
  {
    title: "How customers pay",
    about: "Printed on unpaid invoices. Changing these emails every admin.",
    fields: ["bankName", "branch", "accountName", "accountNumber", "paybill", "paybillAccount", "paymentInstructions"],
  },
  {
    title: "Standard wording",
    about: "What a new invoice or quote starts with. It can be changed on each one.",
    fields: ["note", "invoiceTerms", "quoteTerms"],
  },
]
const LONG = new Set<CompanyField>(["note", "paymentInstructions", "invoiceTerms", "quoteTerms"])

export function CompanyView() {
  const client = useOpsClient()
  // Not refetched behind the form: that would fight with what is being typed.
  const company = useQuery({ queryKey: COMPANY_KEY, queryFn: () => client.company.get(), refetchOnWindowFocus: false, staleTime: Infinity, gcTime: 0 })

  return (
    <div className="space-y-6">
      <div className="space-y-1">
        <h2 className="text-xl font-semibold tracking-tight">Company &amp; billing</h2>
        <p className="max-w-2xl text-sm text-muted-foreground">
          What Admobi prints about itself. Invoices and quotes you have already sent never change.
        </p>
      </div>
      {company.data ? (
        <CompanyForm saved={company.data} />
      ) : company.isError ? (
        <Card className="items-start gap-3 p-5">
          <p role="alert" className="text-sm">
            Couldn&apos;t load the company details. {messageOf(company.error)}
          </p>
          <Button variant="outline" onClick={() => void company.refetch()}>
            Try again
          </Button>
        </Card>
      ) : (
        <Skeleton aria-label="Loading" className="h-[32rem] w-full" />
      )}
    </div>
  )
}

function CompanyForm({ saved }: { saved: CompanyDto }) {
  const client = useOpsClient()
  const queryClient = useQueryClient()
  const [draft, setDraft] = useState<CompanyDetails>(saved.details)
  const [confirming, setConfirming] = useState<Group | null>(null)

  const checked = companySchema.safeParse(draft)
  const errors = new Map(checked.success ? [] : checked.error.issues.map((issue) => [issue.path[0] as CompanyField, issue.message]))
  const only = (group: Group) => Object.fromEntries(group.fields.map((field) => [field, draft[field]])) as Partial<CompanyDetails>
  const changed = new Set(changedFields(saved.details, draft))

  const save = useMutation({
    mutationFn: ({ group, confirmPayment }: { group: Group; confirmPayment: boolean }) =>
      client.company.update({ details: only(group), confirmPayment }),
    onSuccess: (dto, { group }) => {
      queryClient.setQueryData(COMPANY_KEY, dto)
      // Only this card's fields: another may have unsaved typing.
      setDraft((now) => ({ ...now, ...Object.fromEntries(group.fields.map((field) => [field, dto.details[field]])) }))
      toast.success(`${group.title} saved`)
    },
    onError: (error) => toast.error(messageOf(error)),
  })

  const sample = useMutation({
    mutationFn: (tab: Window | null) => client.company.sample(draft).then((pdf) => ({ pdf, tab })),
    onSuccess: ({ pdf, tab }) => {
      const url = URL.createObjectURL(pdf)
      if (tab) tab.location.href = url
      setTimeout(() => URL.revokeObjectURL(url), 60_000)
    },
    onError: (error, tab) => {
      tab?.close()
      toast.error(messageOf(error))
    },
  })

  const submit = (group: Group) => {
    if (changedPaymentFields(saved.details, { ...saved.details, ...only(group) }).length > 0) setConfirming(group)
    else save.mutate({ group, confirmPayment: false })
  }

  const missing = [
    ...(saved.details.taxPin ? [] : ["the KRA PIN"]),
    ...(payToLines(saved.details).length > 0 ? [] : ["a bank account or paybill"]),
  ]

  return (
    <div className="grid items-start gap-6 xl:grid-cols-[minmax(0,1fr)_minmax(0,22rem)]">
      <div className="space-y-6">
        {missing.length > 0 ? (
          <AlertStrip title={`Missing: ${missing.join(" and ")}`} body="New invoices and quotes go out without it until you add it here." />
        ) : null}
        {GROUPS.map((group) => {
          const invalid = group.fields.some((field) => errors.has(field))
          const dirty = group.fields.some((field) => changed.has(field))
          return (
            <Card key={group.title} className="p-5">
              <form
                noValidate
                className="space-y-4"
                onSubmit={(event) => {
                  event.preventDefault()
                  if (dirty && !invalid) submit(group)
                }}
              >
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="space-y-0.5">
                    <h3 className="text-sm font-semibold">{group.title}</h3>
                    <p className="text-xs text-muted-foreground">{group.about}</p>
                  </div>
                  <Button type="submit" size="sm" disabled={!dirty || invalid || save.isPending}>
                    {save.isPending && save.variables.group === group ? "Saving…" : "Save"}
                  </Button>
                </div>
                <div className="grid gap-4 sm:grid-cols-2">
                  {group.fields.map((field) => (
                    <Field
                      key={field}
                      field={field}
                      value={draft[field]}
                      error={changed.has(field) ? errors.get(field) : undefined}
                      onChange={(value) => setDraft((now) => ({ ...now, [field]: value }))}
                    />
                  ))}
                </div>
              </form>
            </Card>
          )
        })}
        <LastChanged email={saved.updated_by_email} at={saved.updated_at ? new Date(saved.updated_at) : null} canSeeActivity />
      </div>

      <aside aria-label="Invoice preview" className="space-y-3 xl:sticky xl:top-20">
        <InvoicePreview details={draft} />
        <Button
          variant="outline"
          size="sm"
          disabled={!checked.success || sample.isPending}
          // The tab must open on the click itself, or the browser blocks it.
          onClick={() => sample.mutate(window.open("", "_blank"))}
        >
          {sample.isPending ? "Making the PDF…" : "Open a sample PDF"}
        </Button>
      </aside>

      <AlertDialog open={confirming !== null} onOpenChange={(open) => (open ? undefined : setConfirming(null))}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Change where customers pay?</AlertDialogTitle>
            <AlertDialogDescription>
              Check every digit. New invoices will send money here, and every admin gets an email about it.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <dl className="space-y-3 text-sm">
            {changedPaymentFields(saved.details, draft).map((field) => (
              <div key={field}>
                <dt className="text-xs text-muted-foreground">{COMPANY_FIELD_LABEL[field]}</dt>
                <dd className="font-medium break-words tabular-nums">
                  <span className="text-muted-foreground line-through">{saved.details[field] || "Empty"}</span>
                  <span className="sr-only"> changes to </span>
                  <span aria-hidden> → </span>
                  {draft[field] || "Empty"}
                </dd>
              </div>
            ))}
          </dl>
          <AlertDialogFooter>
            <AlertDialogCancel>Go back</AlertDialogCancel>
            <AlertDialogAction onClick={() => confirming && save.mutate({ group: confirming, confirmPayment: true })}>
              Change payment details
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  )
}

function Field({ field, value, error, onChange }: { field: CompanyField; value: string; error?: string; onChange: (value: string) => void }) {
  const id = `company-${field}`
  const props = {
    id,
    value,
    "aria-invalid": Boolean(error),
    "aria-describedby": error ? `${id}-error` : undefined,
    onChange: (event: { target: { value: string } }) => onChange(event.target.value),
  }
  return (
    <div className={LONG.has(field) ? "space-y-2 sm:col-span-2" : "space-y-2"}>
      <Label htmlFor={id}>{COMPANY_FIELD_LABEL[field]}</Label>
      {LONG.has(field) ? (
        <Textarea rows={2} {...props} />
      ) : (
        <Input autoComplete="off" inputMode={field === "paybill" ? "numeric" : undefined} {...props} />
      )}
      {error ? (
        <p id={`${id}-error`} className="text-xs text-destructive">
          {error}
        </p>
      ) : null}
    </div>
  )
}

/** A quick look while typing; the sample PDF is the exact result. Paper stays white in dark mode. */
function InvoicePreview({ details }: { details: CompanyDetails }) {
  const lines = [details.contactPerson, details.city, details.email, details.phone, details.website].filter(Boolean)
  const payTo = payToLines(details)
  return (
    <div className="space-y-4 rounded-lg border bg-white p-5 text-xs text-neutral-900 shadow-sm">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0 space-y-0.5 text-neutral-500">
          <p className="text-sm font-semibold break-words text-neutral-900">{details.name || "Company name"}</p>
          {lines.map((line) => (
            <p key={line} className="break-words">
              {line}
            </p>
          ))}
          <p>{details.taxPin ? `KRA PIN ${details.taxPin}` : "KRA PIN not set"}</p>
        </div>
        <p className="text-sm font-bold">INVOICE</p>
      </div>
      <div className="flex justify-between border-y border-neutral-200 py-2">
        <span>Sample campaign</span>
        <span className="tabular-nums">Ksh 50,000.00</span>
      </div>
      <div className="space-y-1">
        <p className="font-semibold">Pay to</p>
        {payTo.length === 0 ? <p className="text-neutral-500">No bank account or paybill yet</p> : null}
        {payTo.map(([label, value]) => (
          <div key={label} className="flex justify-between gap-3">
            <span className="text-neutral-500">{label}</span>
            <span className="text-right break-all tabular-nums">{value}</span>
          </div>
        ))}
      </div>
      {details.paymentInstructions ? <p className="whitespace-pre-line text-neutral-500">{details.paymentInstructions}</p> : null}
      {details.invoiceTerms ? <p className="border-t border-neutral-200 pt-2 whitespace-pre-line text-neutral-500">{details.invoiceTerms}</p> : null}
    </div>
  )
}
