import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { Button, Card, CardHeader, Divided, LoadError, Notice, Row, Screen, Text, type as typeScale, useUi } from "@workspace/mobile-ui"
import { OpsApiError } from "@workspace/ops-api-client"
import {
  HOLD_DAYS,
  HOLD_DAY_OPTIONS,
  bookingFromLead,
  createInFlightGuard,
  emptyBookingBrief,
  readBookingBrief,
  readBookingContact,
  type BookingConflict,
  type LeadDto,
} from "@workspace/ops-contracts"
import { useLocalSearchParams, useRouter } from "expo-router"
import { useEffect, useMemo, useState } from "react"
import { View } from "react-native"

import { CheckRow } from "@/components/announcements/check-row"
import { SectionLabel } from "@/components/app/section-label"
import { SkeletonFormRecord } from "@/components/app/skeleton"
import { BriefFields, ContactFields, TypedField } from "@/components/bookings/booking-fields"
import { ShareLink } from "@/components/bookings/share-link"
import { PickerField } from "@/components/finances/picker-field"
import { formatOpsError, formatSendError } from "@/lib/format-error"
import { API_URL, useOpsClient } from "@/lib/ops-client"
import { usePageHeader } from "@/lib/page-header"
import { entityKeys } from "@/lib/query-keys"
import { useLeaveGuard } from "@/lib/use-leave-guard"

/** `?lead=ID` starts it from what that lead sent. */
export default function BookScreen() {
  usePageHeader("Book for a customer")
  const leadId = Number(useLocalSearchParams<{ lead?: string }>().lead) || null
  const client = useOpsClient()
  const lead = useQuery({ queryKey: entityKeys.detail("leads", leadId ?? 0), queryFn: () => client.leads.get(leadId!), enabled: leadId !== null })
  if (leadId === null) return <BookingForm lead={null} />
  if (lead.data) return <BookingForm lead={lead.data} />
  if (!lead.error) return <SkeletonFormRecord />
  return (
    <Screen>
      <LoadError message={formatOpsError(lead.error, API_URL)} onRetry={() => void lead.refetch()} />
    </Screen>
  )
}

/** What ops fills in while the customer is on the phone. */
function BookingForm({ lead }: { lead: LeadDto | null }) {
  const ui = useUi()
  const client = useOpsClient()
  const router = useRouter()
  const queryClient = useQueryClient()
  const guard = useMemo(() => createInFlightGuard(), [])
  const [start] = useState(() => (lead ? bookingFromLead(lead) : { company: "", contact: { contactName: "", email: "", phone: "" }, brief: emptyBookingBrief }))
  const [org, setOrg] = useState<{ id: number; name: string } | null>(null)
  const [company, setCompany] = useState(start.company)
  const [contact, setContact] = useState(start.contact)
  const [brief, setBrief] = useState(start.brief)
  const [holdDays, setHoldDays] = useState(String(HOLD_DAYS.default))
  const [sendLink, setSendLink] = useState(true)
  const [problem, setProblem] = useState<string | null>(null)
  const [conflict, setConflict] = useState<BookingConflict | null>(null)

  // Offers organizations we already have, so one customer doesn't end up as two.
  const typed = JSON.stringify({ text: company.trim(), email: contact.email.trim(), phone: contact.phone.trim() })
  const [settled, setSettled] = useState(typed)
  useEffect(() => {
    const timer = setTimeout(() => setSettled(typed), 400)
    return () => clearTimeout(timer)
  }, [typed])
  const search = JSON.parse(settled) as { text: string; email: string; phone: string }
  const matches = useQuery({
    queryKey: ["campaigns", "booking-customers", settled],
    queryFn: () => client.bookings.customers(search),
    enabled: !org && (search.text.length >= 3 || search.email.includes("@") || search.phone.replace(/\D/g, "").length >= 9),
    // What was typed about someone isn't worth keeping on the phone.
    gcTime: 0,
  })

  const book = useMutation({
    mutationFn: (body: Parameters<typeof client.bookings.create>[0]) => client.bookings.create(body),
    onSuccess: () => {
      setConflict(null)
      void queryClient.invalidateQueries({ queryKey: ["campaigns"] })
      if (lead) void queryClient.invalidateQueries({ queryKey: entityKeys.all("leads") })
    },
    onError: (failure) => {
      const issues = failure instanceof OpsApiError ? (failure.issues as BookingConflict | undefined) : undefined
      setConflict(issues?.matches || issues?.duplicate ? issues : null)
      setProblem(formatSendError(failure, API_URL))
    },
    onSettled: () => guard.finish(),
  })
  const resend = useMutation({ mutationFn: (id: number) => client.bookings.link(id, true) })
  const busy = book.isPending
  const made = book.data
  const touched = company !== start.company || contact !== start.contact || brief !== start.brief
  useLeaveGuard(touched && !made)

  const save = (confirmed: boolean) => {
    const who = readBookingContact(contact)
    if ("error" in who) return setProblem(who.error)
    if (!org && !company.trim()) return setProblem("Enter the company, or the person's name if there isn't one")
    const what = readBookingBrief(brief)
    if ("error" in what) return setProblem(what.error)
    if (!guard.tryStart()) return
    setProblem(null)
    book.mutate({
      orgId: org?.id ?? null,
      company: org?.name ?? company.trim(),
      ...who.contact,
      brief: what.brief,
      holdDays: Number(holdDays),
      leadId: lead?.id ?? null,
      sendLink: sendLink && !!who.contact.email,
      confirmed,
    })
  }

  if (made) {
    const wanted = sendLink && !!contact.email.trim()
    return (
      <Screen footer={<Button label="Open the booking" onPress={() => router.replace(`/(ops)/campaigns/${made.id}` as never)} />}>
        <Notice
          tone={wanted && !made.emailed ? "review" : "good"}
          icon={wanted && !made.emailed ? "alert-circle" : "check"}
          title="Booked. The space is being held."
          detail={made.emailed ? `We emailed the link to ${contact.email.trim()}.` : wanted ? "The email didn't send. Share the link instead." : "Share the link so they can pay."}
        />
        <Text style={{ ...typeScale.body, color: ui.muted }}>The customer pays and adds artwork on this page. They don&rsquo;t need an account.</Text>
        <ShareLink campaign={brief.name.trim()} url={made.url} />
        {contact.email.trim() ? (
          <Button sends size="medium" kind="secondary" icon="mail" label={made.emailed || resend.isSuccess ? "Resend email" : "Email link"} loading={resend.isPending} onPress={() => resend.mutate(made.id)} />
        ) : null}
        {resend.isSuccess ? <Notice tone="good" icon="check" title={`Link sent to ${contact.email.trim()}`} /> : null}
        {resend.error ? <Notice title={formatOpsError(resend.error, API_URL)} /> : null}
      </Screen>
    )
  }

  const offered = org ? [] : (conflict?.matches ?? matches.data?.items ?? [])
  return (
    <Screen
      footer={
        <View style={{ flex: 1, gap: 8 }}>
          {/* Beside the button, because the field at fault can be scrolled out of sight. */}
          {problem ? (
            <Text accessibilityRole="alert" style={{ ...typeScale.meta, color: ui.bad }}>
              {problem}
            </Text>
          ) : null}
          {conflict ? <Button sends kind="secondary" label={conflict.duplicate ? "Book it anyway" : "It's someone else, book anyway"} disabled={busy} onPress={() => save(true)} /> : null}
          <Button sends label="Book and hold the space" loading={busy} onPress={() => save(false)} />
        </View>
      }
    >
      <SectionLabel title="Customer" />
      {org ? (
        <Card flush>
          <Row title={org.name} detail="Books under this organization." trailing={<Button size="medium" kind="secondary" label="Change" disabled={busy} onPress={() => setOrg(null)} />} />
        </Card>
      ) : (
        <TypedField label="Company" autoCapitalize="words" maxLength={160} value={company} onChangeText={setCompany} editable={!busy} />
      )}
      <ContactFields value={contact} onChange={setContact} disabled={busy} />
      {offered.length > 0 ? (
        <Card flush>
          <CardHeader title="Is it one of these?" />
          <Divided>
            {offered.map((m) => (
              <Row
                key={m.orgId}
                title={m.name}
                detail={[m.reason, m.email].filter(Boolean).join(" · ")}
                trailing={
                  <Button
                    size="medium"
                    kind="secondary"
                    label="Use this one"
                    disabled={busy}
                    onPress={() => {
                      setOrg({ id: m.orgId, name: m.name })
                      setConflict(null)
                      setProblem(null)
                    }}
                  />
                }
              />
            ))}
          </Divided>
        </Card>
      ) : null}

      <SectionLabel title="Campaign" />
      <BriefFields value={brief} onChange={setBrief} disabled={busy} />

      <SectionLabel title="Payment" />
      <PickerField label="Hold the space for" placeholder="Choose" options={HOLD_DAY_OPTIONS} value={holdDays} onSelect={setHoldDays} disabled={busy} />
      <Text style={{ ...typeScale.meta, color: ui.muted }}>It&rsquo;s released if they haven&rsquo;t paid by then, or when the campaign is due to start.</Text>
      <Card flush>
        <CheckRow label="Email them the payment link now" detail={contact.email.trim() ? undefined : "Needs an email above."} checked={sendLink && !!contact.email.trim()} disabled={busy || !contact.email.trim()} onPress={() => setSendLink(!sendLink)} />
      </Card>
    </Screen>
  )
}
