"use client"

import { useState } from "react"
import Link from "next/link"
import { useRouter } from "next/navigation"
import { useQuery, useQueryClient } from "@tanstack/react-query"
import { toast } from "sonner"

import {
  HOLD_DAYS,
  HOLD_DAY_OPTIONS,
  bookingFromLead,
  emptyBookingBrief,
  readBookingBrief,
  readBookingContact,
  type BookingConflict,
  type BookingCreatedDto,
  type LeadDto,
} from "@workspace/ops-contracts"
import { OpsApiError, formatApiError } from "@workspace/ops-api-client"
import { ApiErrorBanner } from "@workspace/ui/components/api-error-banner"
import { Button } from "@workspace/ui/components/button"
import { Checkbox } from "@workspace/ui/components/checkbox"
import { Input } from "@workspace/ui/components/input"
import { Skeleton } from "@workspace/ui/components/skeleton"
import { PageHero } from "@/components/ui/page-hero"
import { SectionCard } from "@/components/ui/section-card"
import { useOpsClient } from "@/lib/ops-client"
import { useDebouncedValue } from "@/lib/use-debounced-value"
import { ActionButton, BriefFields, Choice, ContactFields, Field, FormError } from "./booking-form"
import { CopyField } from "./copy-field"

type Org = { id: number; name: string }

/** Starts from a lead when it comes from one. */
export function NewBooking({ leadId }: { leadId: number | null }) {
  const client = useOpsClient()
  const lead = useQuery({ queryKey: ["booking-lead", leadId], queryFn: () => client.leads.get(leadId!), enabled: leadId != null })
  if (leadId != null && lead.isPending) return <Skeleton className="h-96 w-full max-w-4xl rounded-lg" />
  return (
    <>
      {lead.isError ? <ApiErrorBanner message={`Couldn't load the lead: ${formatApiError(lead.error)}`} onRetry={() => void lead.refetch()} /> : null}
      <NewBookingForm key={lead.data?.id ?? "blank"} lead={lead.data ?? null} />
    </>
  )
}

/** The form ops fills in while the customer is on the phone. */
function NewBookingForm({ lead }: { lead: LeadDto | null }) {
  const client = useOpsClient()
  const router = useRouter()
  const queryClient = useQueryClient()
  const [org, setOrg] = useState<Org | null>(null)
  const [start] = useState(() => (lead ? bookingFromLead(lead) : { company: "", contact: { contactName: "", email: "", phone: "" }, brief: emptyBookingBrief }))
  const [company, setCompany] = useState(start.company)
  const [contact, setContact] = useState(start.contact)
  const [brief, setBrief] = useState(start.brief)
  const [holdDays, setHoldDays] = useState(String(HOLD_DAYS.default))
  const [sendLink, setSendLink] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [warning, setWarning] = useState<BookingConflict | null>(null)
  const [saving, setSaving] = useState(false)
  const [done, setDone] = useState<BookingCreatedDto | null>(null)

  // Offers organizations we already have, so one customer doesn't end up as two.
  const typed = useDebouncedValue(JSON.stringify({ text: company.trim(), email: contact.email.trim(), phone: contact.phone.trim() }), 400)
  const search = JSON.parse(typed) as { text: string; email: string; phone: string }
  const matches = useQuery({
    queryKey: ["booking-customers", typed],
    queryFn: () => client.bookings.customers(search),
    enabled: !org && (search.text.length >= 3 || search.email.includes("@") || search.phone.replace(/\D/g, "").length >= 9),
  })

  async function save(confirmed = false) {
    setError(null)
    const who = readBookingContact(contact)
    if ("error" in who) return setError(who.error)
    if (!org && !company.trim()) return setError("Enter the company, or the person's name if there isn't one")
    const what = readBookingBrief(brief)
    if ("error" in what) return setError(what.error)
    setSaving(true)
    try {
      const made = await client.bookings.create({
        orgId: org?.id ?? null,
        company: org?.name ?? company.trim(),
        ...who.contact,
        brief: what.brief,
        holdDays: Number(holdDays),
        leadId: lead?.id ?? null,
        sendLink: sendLink && !!who.contact.email,
        confirmed,
      })
      setWarning(null)
      setDone(made)
      void queryClient.invalidateQueries({ queryKey: ["ops-campaigns"] })
      if (sendLink && who.contact.email && !made.emailed) toast.error("It's booked, but the email didn't send. Copy the link instead.")
    } catch (e) {
      const issues = e instanceof OpsApiError ? (e.issues as BookingConflict | undefined) : undefined
      setWarning(issues?.matches || issues?.duplicate ? issues : null)
      setError(formatApiError(e))
    } finally {
      setSaving(false)
    }
  }

  if (done) {
    return (
      <div className="mx-auto flex w-full max-w-xl flex-col gap-6 py-6">
        <SectionCard title="Booked. The space is being held.">
          <div className="grid gap-4">
            <p className="text-sm text-muted-foreground">
              {done.emailed ? `We emailed the link to ${contact.email.trim()}. ` : ""}
              The customer pays and adds artwork on this page. They don&rsquo;t need an account.
            </p>
            <CopyField label="Booking link" value={done.url} />
            <div className="flex flex-wrap gap-2">
              <Button onClick={() => router.push(`/campaigns/${done.id}`)}>Open the booking</Button>
              {contact.email.trim() ? (
                <ActionButton
                  variant="outline"
                  run={() =>
                    client.bookings.link(done.id, true).then(
                      () => {
                        setDone({ ...done, emailed: true })
                        toast.success(`Link sent to ${contact.email.trim()}`)
                      },
                      (e) => toast.error(formatApiError(e)),
                    )
                  }
                >
                  {done.emailed ? "Resend email" : "Email link"}
                </ActionButton>
              ) : null}
              <Button variant="outline" asChild><Link href="/campaigns">Back to campaigns</Link></Button>
            </div>
          </div>
        </SectionCard>
      </div>
    )
  }

  const offered = org ? [] : (warning?.matches ?? matches.data?.items ?? [])
  return (
    <form
      className="flex w-full max-w-4xl flex-1 flex-col gap-6"
      onSubmit={(e) => {
        e.preventDefault()
        void save()
      }}
    >
      <PageHero title="Book for a customer" description="For someone who called or emailed. We hold the space while they pay, and they don't need an account." />

      <SectionCard title="Customer">
        <div className="grid gap-4 sm:grid-cols-2">
          <Field id="bk-company" label="Company" hint={org ? "Books under this organization." : undefined}>
            {org ? (
              <div className="flex items-center gap-2">
                <Input id="bk-company" value={org.name} disabled />
                <Button type="button" variant="outline" onClick={() => setOrg(null)}>Change</Button>
              </div>
            ) : (
              <Input id="bk-company" value={company} maxLength={160} onChange={(e) => setCompany(e.target.value)} />
            )}
          </Field>
          <ContactFields value={contact} onChange={setContact} />
          {offered.length > 0 ? (
            <div className="rounded-lg border p-3 sm:col-span-2" role="status">
              <p className="mb-2 text-sm font-medium">Is it one of these?</p>
              <ul className="grid gap-1.5">
                {offered.map((m) => (
                  <li key={m.orgId} className="flex flex-wrap items-center justify-between gap-2 text-sm">
                    <span className="min-w-0 [overflow-wrap:anywhere]">
                      {m.name} <span className="text-muted-foreground">· {m.reason}{m.email ? ` · ${m.email}` : ""}</span>
                    </span>
                    <Button type="button" size="sm" variant="outline" onClick={() => { setOrg({ id: m.orgId, name: m.name }); setWarning(null); setError(null) }}>
                      Use this one
                    </Button>
                  </li>
                ))}
              </ul>
            </div>
          ) : null}
        </div>
      </SectionCard>

      <SectionCard title="Campaign"><BriefFields value={brief} onChange={setBrief} /></SectionCard>

      <SectionCard title="Payment">
        <div className="grid gap-4 sm:grid-cols-2">
          <Field id="bk-hold" label="Hold the space for" hint="It's released if they haven't paid by then, or when the campaign is due to start.">
            <Choice
              id="bk-hold"
              value={holdDays}
              onChange={setHoldDays}
              options={HOLD_DAY_OPTIONS}
            />
          </Field>
          <label className="flex items-center gap-2 self-center text-sm">
            <Checkbox checked={sendLink && !!contact.email.trim()} disabled={!contact.email.trim()} onCheckedChange={(on) => setSendLink(on === true)} />
            Email them the payment link now
          </label>
        </div>
      </SectionCard>

      <div className="flex flex-wrap items-center gap-3 pb-6">
        <Button type="submit" loading={saving} loadingText="Booking…">Book and hold the space</Button>
        {warning ? (
          <Button type="button" variant="outline" disabled={saving} onClick={() => void save(true)}>
            {warning.duplicate ? "Book it anyway" : "It's someone else, book anyway"}
          </Button>
        ) : null}
        <FormError>{error}</FormError>
      </div>
    </form>
  )
}
