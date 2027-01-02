"use client"

import { useRef, useState, type ReactNode } from "react"
import { useQuery, useQueryClient } from "@tanstack/react-query"
import { Trash2 } from "lucide-react"
import { toast } from "sonner"

import {
  BOOKING_PAYMENT_METHODS,
  CREATIVE_FILE_EXTENSIONS,
  CREATIVE_FORMATS_LABEL,
  HOLD_DAYS,
  HOLD_DAY_OPTIONS,
  bookingArtworkCheck,
  bookingBriefFrom,
  formatKes,
  moneyOutcomeUnknown,
  readBookingBrief,
  readBookingContact,
  type CampaignDto,
  type CampaignFormat,
  type OpsBookingDto,
} from "@workspace/ops-contracts"
import { OpsApiError, formatApiError } from "@workspace/ops-api-client"
import { ApiErrorBanner } from "@workspace/ui/components/api-error-banner"
import { Button } from "@workspace/ui/components/button"
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@workspace/ui/components/dropdown-menu"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@workspace/ui/components/dialog"
import { Input } from "@workspace/ui/components/input"
import { Skeleton } from "@workspace/ui/components/skeleton"
import { OpsMediaPicker } from "@/components/media/ops-media-picker"
import { SectionCard, SectionRow, SectionRows } from "@/components/ui/section-card"
import { formatDateTime, formatLabel } from "@/lib/format"
import { useOpsClient } from "@/lib/ops-client"
import { OPS_MEDIA_KEY } from "@/lib/use-ops-media"
import { ActionButton, BriefFields, Choice, ContactFields, Field, FormError } from "./booking-form"
import { BookingStagePill } from "./bookings-waiting"
import { CopyField } from "./copy-field"

type Open = "pay" | "edit" | "hold" | "cancel" | "media" | null
const FIT = { ok: "Ready for campaign", warn: "May look soft", fail: "Can't be used" }
const EDITABLE = new Set(["draft", "changes_requested"])

/** Everything ops can do for a campaign they booked, on its detail page. */
export function BookingPanel({ campaign, canRecordPayment }: { campaign: CampaignDto; canRecordPayment: boolean }) {
  const client = useOpsClient()
  const queryClient = useQueryClient()
  const id = campaign.id
  const { data: booking, error, refetch } = useQuery({
    queryKey: ["ops-campaigns", "booking", id],
    queryFn: () => client.bookings.get(id),
  })
  const [open, setOpen] = useState<Open>(null)
  const [link, setLink] = useState<string | null>(null)
  const [uploading, setUploading] = useState(false)
  const file = useRef<HTMLInputElement>(null)
  const refresh = () => queryClient.invalidateQueries({ queryKey: ["ops-campaigns"] })

  /** Runs an action, says how it went, and shows where the booking stands either way. */
  async function act(run: () => Promise<unknown>, done: string) {
    try {
      await run()
      toast.success(done)
      return true
    } catch (e) {
      toast.error(formatApiError(e))
      return false
    } finally {
      void refresh()
    }
  }

  const addArtwork = (add: () => Promise<{ warning: string | null }>) =>
    act(async () => {
      const { warning } = await add()
      if (warning) toast.warning(warning)
    }, "Artwork added")

  if (!booking) {
    return error ? <ApiErrorBanner message={formatApiError(error)} onRetry={() => void refetch()} /> : <Skeleton className="h-64 w-full rounded-lg" />
  }

  const editable = EDITABLE.has(campaign.status)
  const unpaid = editable && !booking.funded
  const close = () => setOpen(null)

  return (
    <SectionCard title="Booked for a customer" action={<BookingStagePill stage={booking.stage} />} flush>
      <SectionRows>
        <SectionRow label="Still to pay" value={booking.dueKes ? formatKes(booking.dueKes) : booking.funded ? "Paid" : "Nothing"} />
        {booking.holdUntil ? <SectionRow label="Space held until" value={formatDateTime(booking.holdUntil)} /> : null}
        <SectionRow label="Artwork missing" value={booking.missingArtwork.join(", ") || "None"} />
        <SectionRow label="Account" value={booking.noAccount ? "Not created yet" : "Yes"} />
        <SectionRow label="Booked by" value={booking.bookedBy ?? "—"} />
      </SectionRows>

      {booking.files.length > 0 ? (
        <ul className="divide-y border-t">
          {booking.files.map((f) => (
            <li key={f.id} className="flex items-center justify-between gap-3 px-4 py-2 text-sm">
              <span className="min-w-0">
                <span className="block truncate" title={f.name}>{f.name}</span>
                {f.addedBy ? <span className="text-xs text-muted-foreground">{f.addedBy}</span> : null}
              </span>
              {editable ? (
                <ActionButton size="icon-sm" variant="ghost" aria-label={`Remove ${f.name}`} run={() => act(() => client.bookings.removeArtwork(id, f.id), "Removed")}>
                  <Trash2 aria-hidden />
                </ActionButton>
              ) : null}
            </li>
          ))}
        </ul>
      ) : null}

      {booking.stage !== "cancelled" ? (
        <div className="grid gap-2 border-t p-4">
          {link ? <CopyField label="Booking link" value={link} /> : null}
          <div className="flex flex-wrap gap-2">
            {!link ? (
              <ActionButton size="sm" variant="outline" run={() => client.bookings.link(id, false).then((r) => setLink(r.url), (e) => toast.error(formatApiError(e)))}>
                Get link
              </ActionButton>
            ) : null}
            {booking.email ? (
              <ActionButton size="sm" variant="outline" run={() => act(() => client.bookings.link(id, true), `Link sent to ${booking.email}`)}>
                Resend email
              </ActionButton>
            ) : null}
            {unpaid && canRecordPayment ? <Button size="sm" variant="outline" onClick={() => setOpen("pay")}>Record payment</Button> : null}
            {campaign.status === "draft" ? (
              <Button size="sm" variant="outline" onClick={() => setOpen("hold")}>{booking.stage === "hold_lapsed" ? "Hold again" : "Change hold"}</Button>
            ) : null}
            {editable ? (
              <DropdownMenu modal={false}>
                <DropdownMenuTrigger asChild>
                  <Button size="sm" variant="outline" loading={uploading} loadingText="Uploading…">Add artwork</Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="start" className="w-56">
                  <DropdownMenuItem onSelect={() => file.current?.click()}>From this computer</DropdownMenuItem>
                  <DropdownMenuItem onSelect={() => setOpen("media")}>From the Media Manager</DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
            ) : null}
            {editable ? <Button size="sm" variant="outline" onClick={() => setOpen("edit")}>Edit</Button> : null}
            {booking.canCancel ? (
              <Button size="sm" variant="ghost" className="text-destructive hover:text-destructive" onClick={() => setOpen("cancel")}>Cancel booking</Button>
            ) : null}
          </div>
          {editable && booking.dueKes === 0 && booking.missingArtwork.length === 0 ? (
            <ActionButton size="sm" run={() => act(() => client.bookings.submit(id), "Sent to review")}>Send to review</ActionButton>
          ) : null}
          <input
            ref={file}
            type="file"
            className="sr-only"
            tabIndex={-1}
            aria-label={`Artwork file, ${CREATIVE_FORMATS_LABEL}`}
            accept={CREATIVE_FILE_EXTENSIONS.join(",")}
            onChange={(e) => {
              const picked = e.target.files?.[0]
              e.target.value = ""
              if (!picked) return
              setUploading(true)
              void addArtwork(() => client.bookings.addArtwork(id, picked)).finally(() => setUploading(false))
            }}
          />
        </div>
      ) : null}

      {open === "media" ? (
        <OpsMediaPicker
          title="Add artwork"
          description="The customer gets their own copy. Changing or deleting the file in the Media Manager doesn't touch it."
          accept={CREATIVE_FILE_EXTENSIONS}
          check={(asset) => {
            const { level, message } = bookingArtworkCheck(campaign.format as CampaignFormat, asset)
            return { level, label: FIT[level], why: message ?? undefined }
          }}
          onPick={async (asset) => {
            const added = await addArtwork(() => client.bookings.addArtworkFromMedia(id, asset.id))
            void queryClient.invalidateQueries({ queryKey: OPS_MEDIA_KEY })
            if (added) close()
          }}
          onClose={close}
        />
      ) : null}
      {open === "pay" ? <PaymentDialog booking={booking} onClose={close} onDone={refresh} /> : null}
      {open === "hold" ? (
        <HoldDialog onClose={close} onSave={(holdDays) => act(() => client.bookings.update(id, { holdDays }), "Hold updated").then((ok) => { if (ok) close() })} />
      ) : null}
      {open === "edit" ? <EditDialog campaign={campaign} booking={booking} onClose={close} onDone={() => { setLink(null); void refresh() }} /> : null}
      {open === "cancel" ? (
        <Shell
          title="Cancel this booking?"
          description={`The space is released, the customer's link stops working and we tell them.${booking.funded ? " What they paid stays in their balance for you to refund or use." : ""}`}
          onClose={close}
          footer={<ActionButton variant="destructive" run={() => act(() => client.bookings.cancel(id), "Booking cancelled").then((ok) => { if (ok) close() })}>Cancel booking</ActionButton>}
        />
      ) : null}
    </SectionCard>
  )
}

function Shell({ title, description, onClose, footer, wide, children }: { title: string; description: string; onClose: () => void; footer: ReactNode; wide?: boolean; children?: ReactNode }) {
  return (
    <Dialog open onOpenChange={(next) => { if (!next) onClose() }}>
      <DialogContent className={`max-h-[90vh] overflow-y-auto ${wide ? "sm:max-w-2xl" : "sm:max-w-md"}`}>
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>{description}</DialogDescription>
        </DialogHeader>
        {children}
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>Close</Button>
          {footer}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

function HoldDialog({ onClose, onSave }: { onClose: () => void; onSave: (days: number) => Promise<unknown> }) {
  const [days, setDays] = useState(String(HOLD_DAYS.default))
  return (
    <Shell title="Hold the space" description="Counts from now, and never past the day the campaign starts." onClose={onClose} footer={<ActionButton run={() => onSave(Number(days))}>Save</ActionButton>}>
      <Field id="hold-days" label="Hold for">
        <Choice id="hold-days" value={days} onChange={setDays} options={HOLD_DAY_OPTIONS} />
      </Field>
    </Shell>
  )
}

function PaymentDialog({ booking, onClose, onDone }: { booking: OpsBookingDto; onClose: () => void; onDone: () => Promise<unknown> }) {
  const client = useOpsClient()
  const [amount, setAmount] = useState(String(booking.dueKes))
  const [method, setMethod] = useState<(typeof BOOKING_PAYMENT_METHODS)[number]>("bank")
  const [reference, setReference] = useState("")
  const [error, setError] = useState<string | null>(null)

  async function save() {
    setError(null)
    const amountKes = Number(amount.replace(/[, ]/g, ""))
    if (!(amountKes > 0)) return setError("Enter the amount that arrived")
    if (reference.trim().length < 3) return setError("Enter the bank or M-Pesa reference")
    try {
      const r = await client.bookings.recordPayment(booking.id, { amountKes, method, reference: reference.trim() })
      if (r.funded) toast.success("Recorded. The booking is paid for.")
      else if (r.spaceProblem) toast.warning(`Recorded as credit, but it isn't booked: ${r.spaceProblem}`)
      else toast.success(`Recorded. ${formatKes(r.dueKes)} still to pay.`)
      onClose()
    } catch (e) {
      // Trying again is safe: the same reference can't be recorded twice.
      setError(moneyOutcomeUnknown(e instanceof OpsApiError ? e.status : null) ? "We didn't get an answer. Try again with the same reference: it can't be recorded twice." : formatApiError(e))
    } finally {
      void onDone()
    }
  }

  return (
    <Shell title="Record a payment" description="Only for money you have seen arrive. It is audited and can't be edited afterwards." onClose={onClose} footer={<ActionButton run={save}>Record payment</ActionButton>}>
      <div className="grid gap-4">
        <Field id="pay-amount" label="Amount (KES)"><Input id="pay-amount" inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} /></Field>
        <Field id="pay-method" label="Paid by">
          <Choice id="pay-method" value={method} onChange={(v) => setMethod(v as typeof method)} options={BOOKING_PAYMENT_METHODS.map((m) => ({ value: m, label: m === "mpesa" ? "M-Pesa" : formatLabel(m) }))} />
        </Field>
        <Field id="pay-ref" label="Reference"><Input id="pay-ref" value={reference} onChange={(e) => setReference(e.target.value)} placeholder="Bank or M-Pesa code" /></Field>
        <FormError>{error}</FormError>
      </div>
    </Shell>
  )
}

function EditDialog({ campaign, booking, onClose, onDone }: { campaign: CampaignDto; booking: OpsBookingDto; onClose: () => void; onDone: () => void }) {
  const client = useOpsClient()
  const [was] = useState(() => ({ brief: bookingBriefFrom(campaign), contact: { contactName: booking.contactName ?? "", email: booking.email ?? "", phone: booking.phone ?? "" } }))
  const [brief, setBrief] = useState(was.brief)
  const [contact, setContact] = useState(was.contact)
  const [error, setError] = useState<string | null>(null)
  const briefChanged = JSON.stringify(brief) !== JSON.stringify(was.brief)
  const contactChanged = JSON.stringify(contact) !== JSON.stringify(was.contact)

  async function save() {
    setError(null)
    const who = readBookingContact(contact)
    if ("error" in who) return setError(who.error)
    const what = readBookingBrief(brief)
    if ("error" in what) return setError(what.error)
    if (!briefChanged && !contactChanged) return onClose()
    try {
      // Only what changed: moving nothing must not re-check the space or the start date.
      await client.bookings.update(campaign.id, { ...(briefChanged ? { brief: what.brief } : {}), ...(contactChanged ? { contact: who.contact } : {}) })
      toast.success("Booking updated")
      onClose()
    } catch (e) {
      setError(formatApiError(e))
    } finally {
      onDone()
    }
  }

  return (
    <Shell wide title="Edit booking" description="If the new version doesn't fit the space left, nothing changes. A new email address gets its own link and the old links stop working." onClose={onClose} footer={<ActionButton run={save}>Save</ActionButton>}>
      <div className="grid gap-6">
        <div className="grid gap-4 sm:grid-cols-2"><ContactFields value={contact} onChange={setContact} /></div>
        <BriefFields value={brief} onChange={setBrief} budgetLocked={booking.funded} />
        <FormError>{error}</FormError>
      </div>
    </Shell>
  )
}
