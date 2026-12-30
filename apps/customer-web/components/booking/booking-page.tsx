"use client"

import { useEffect, useRef, useState, type ReactNode } from "react"
import { useQuery, useQueryClient } from "@tanstack/react-query"
import { Trash2 } from "lucide-react"

import {
  CREATIVE_FILE_EXTENSIONS,
  CREATIVE_FORMATS_LABEL,
  MAX_CREATIVE_BYTES,
  formatKes,
  specsForFormat,
  type BookingPaymentStatusDto,
  type BookingStage,
  type CampaignFormat,
  type MediaUploadTicketDto,
  type PublicBookingDto,
  type StatusTone,
} from "@workspace/ops-contracts"
import { FORMAT_LABELS, flightRange } from "@workspace/ops-contracts/campaign-flight"
import { publicApiFetch, sendToStorage } from "@workspace/ops-api-client"
import { Logo } from "@workspace/ui/brand/logo"
import { Button } from "@workspace/ui/components/button"
import { Card, CardContent } from "@workspace/ui/components/card"
import { StatusPill } from "@workspace/ui/components/dashboard/status-pill"
import { Input } from "@workspace/ui/components/input"
import { Label } from "@workspace/ui/components/label"
import { useReceiptPrinterStage } from "@workspace/ui/components/receipt-printer"
import { Skeleton } from "@workspace/ui/components/skeleton"

import { PaymentPrinter } from "@/components/billing/payment-printer"

const SUPPORT_EMAIL = "support@admobihq.com"
/** Paystack usually confirms in seconds; M-Pesa can take a minute. */
const POLL_MS = 3_000
const POLL_FOR_MS = 3 * 60_000

const until = (iso: string) =>
  new Date(iso).toLocaleString("en-KE", { weekday: "long", day: "numeric", month: "long", hour: "numeric", minute: "2-digit", timeZone: "Africa/Nairobi" })

const STAGE: Record<BookingStage, { tone: StatusTone; pill: string; title: string; body: (b: PublicBookingDto) => string }> = {
  awaiting_payment: {
    tone: "warning",
    pill: "Waiting for payment",
    title: "Pay to confirm your booking",
    body: (b) => `We're keeping your space until ${b.holdUntil ? until(b.holdUntil) : "you pay"}. After that it can go to someone else.`,
  },
  hold_lapsed: {
    tone: "serious",
    pill: "No longer held",
    title: "Your space is no longer held",
    body: () => "You can still pay if it's free. We check that before you're charged.",
  },
  needs_artwork: {
    tone: "warning",
    pill: "Artwork needed",
    title: "You're booked. Now add your artwork",
    body: () => "Your payment arrived and the space is yours. The campaign can't run until we have your artwork and have checked it.",
  },
  changes_requested: {
    tone: "serious",
    pill: "Changes needed",
    title: "We need a change before this can run",
    body: (b) => b.reviewReason ?? "Update your artwork, then send it again.",
  },
  in_review: { tone: "neutral", pill: "In review", title: "We're checking your campaign", body: () => "Everything is in. We'll email you once it's approved." },
  approved: { tone: "good", pill: "Approved", title: "Your campaign is approved", body: (b) => FLIGHT[b.flightPhase] ?? "It runs on the dates below." },
  rejected: { tone: "serious", pill: "Not approved", title: "This campaign wasn't approved", body: (b) => b.reviewReason ?? "Contact us to talk about what's next. Anything you paid is still yours." },
  cancelled: { tone: "neutral", pill: "Cancelled", title: "This booking was cancelled", body: () => "Contact us if you'd like to book again." },
}
/** Their money is on the account, but the space went before it arrived. */
const PAID_NO_SPACE: (typeof STAGE)[BookingStage] = {
  tone: "serious",
  pill: "Space not confirmed",
  title: "We have your payment, but not your space",
  body: () => "The space was taken before your payment reached us. Your money is safe, and we'll contact you about new dates or a refund. Please don't pay again.",
}
const FLIGHT: Partial<Record<PublicBookingDto["flightPhase"], string>> = {
  live: "It's running now.",
  completed: "It has finished running. Thank you for advertising with us.",
}

export function BookingPage({ token, reference }: { token: string; reference: string | null }) {
  const api = `bookings/${encodeURIComponent(token)}`
  const queryClient = useQueryClient()
  const key = ["booking", token]
  const { data, isPending } = useQuery({
    queryKey: key,
    queryFn: () => publicApiFetch<PublicBookingDto>(api),
    refetchOnWindowFocus: true,
  })
  const refresh = () => queryClient.invalidateQueries({ queryKey: key })
  const payment = usePaymentReturn(token, reference)

  let content: ReactNode
  if (isPending || !data) {
    content = (
      <div className="grid gap-4" role="status" aria-label="Loading your booking">
        <Skeleton className="h-8 w-3/4" />
        <Skeleton className="h-40 w-full rounded-xl" />
        <Skeleton className="h-40 w-full rounded-xl" />
      </div>
    )
  } else if (!data.ok) {
    content = (
      <div className="grid gap-3">
        <h1 className="text-2xl font-semibold tracking-tight">{data.status === 404 ? "This link no longer works" : "We couldn't load your booking"}</h1>
        <p className="text-muted-foreground">
          {data.status === 404 ? "It may have been replaced by a newer one. Check your latest email from us, or contact us for a new link." : data.message}
        </p>
        {data.status === 404 ? null : <Button className="h-11 justify-self-start" onClick={() => void refresh()}>Try again</Button>}
      </div>
    )
  } else {
    content = <Booking api={api} booking={data.data} payment={payment} refresh={refresh} />
  }

  return (
    <div className="min-h-dvh bg-background">
      <header className="flex h-14 items-center border-b px-4 sm:px-8">
        <Logo markHeight={18} wordmarkClassName="text-sm font-semibold leading-none" />
      </header>
      <main className="mx-auto w-full max-w-xl px-4 py-8 sm:py-12">{content}</main>
      <footer className="mx-auto w-full max-w-xl px-4 pb-24 text-sm text-muted-foreground">
        Questions? Email <a className="font-medium text-foreground underline underline-offset-4" href={`mailto:${SUPPORT_EMAIL}`}>{SUPPORT_EMAIL}</a>.
      </footer>
    </div>
  )
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <Card className="shadow-none">
      <CardContent className="grid gap-4">
        <h2 className="text-base font-semibold">{title}</h2>
        {children}
      </CardContent>
    </Card>
  )
}

const Problem = ({ children }: { children: ReactNode }) => (children ? <p role="alert" className="text-sm text-destructive">{children}</p> : null)

function Booking({ api, booking: b, payment, refresh }: { api: string; booking: PublicBookingDto; payment: Payment; refresh: () => Promise<unknown> }) {
  const unpaidStage = b.stage === "awaiting_payment" || b.stage === "hold_lapsed"
  const copy = unpaidStage && b.dueKes === 0 ? PAID_NO_SPACE : STAGE[b.stage]
  const [sending, setSending] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const receipt = payment.receipt
  const stage = useReceiptPrinterStage(receipt?.paid ?? false)
  // The rest waits for the receipt, so it doesn't still ask them to pay.
  const printing = receipt && !receipt.gaveUp && stage !== "complete"

  async function submit() {
    setSending(true)
    setError(null)
    const res = await publicApiFetch(`${api}/submit`, { method: "POST" })
    if (!res.ok) setError(res.message)
    await refresh()
    setSending(false)
  }

  const printer = receipt ? (
    <div className="flex justify-center">
      <PaymentPrinter
        stage={stage}
        gaveUp={receipt.gaveUp}
        reference={receipt.reference}
        payment={receipt.view}
        purpose="Campaign payment"
        slowNote="Taking longer than usual. We'll email you when it lands."
        note={`For ${b.campaignName}`}
      />
    </div>
  ) : null
  if (printing) return printer

  return (
    <div className="grid gap-6">
      {printer}
      <div className="grid gap-3">
        <StatusPill tone={copy.tone}>{copy.pill}</StatusPill>
        <h1 className="text-2xl font-semibold tracking-tight text-balance">{copy.title}</h1>
        <p className="whitespace-pre-line text-muted-foreground [overflow-wrap:anywhere]">{copy.body(b)}</p>
      </div>

      {payment.message ? <div role="status" className="rounded-xl border bg-muted/40 p-4 text-sm">{payment.message}</div> : null}

      <Section title={b.campaignName}>
        <dl className="grid gap-2 text-sm">
          {[
            ["For", b.company],
            ["Areas", b.market],
            ["Dates", flightRange(b.startsOn, b.endsOn)],
            ["Runs on", FORMAT_LABELS[b.format] ?? b.format],
            ["Total", formatKes(b.budgetKes)],
          ].map(([label, value]) => (
            <div key={label} className="flex justify-between gap-4">
              <dt className="text-muted-foreground">{label}</dt>
              <dd className="min-w-0 text-right font-medium [overflow-wrap:anywhere]">{value || "—"}</dd>
            </div>
          ))}
        </dl>
      </Section>

      {/* Not while a payment is being confirmed: they would pay twice. */}
      {b.canPay && !payment.open ? <Pay api={api} booking={b} refresh={refresh} /> : null}
      {b.canUpload || b.files.length > 0 ? <Artwork api={api} booking={b} refresh={refresh} /> : null}

      {b.canSubmit ? (
        <div className="grid gap-2">
          <Button size="lg" className="h-12 text-base" loading={sending} loadingText="Sending…" onClick={() => void submit()}>Send for review</Button>
          <Problem>{error}</Problem>
        </div>
      ) : null}

      {b.canClaim ? <Account api={api} /> : null}
    </div>
  )
}

/** `open`: we don't yet know how it went. */
type Payment = {
  message: string | null
  open: boolean
  /** What the printer shows: only while a payment is confirming, or once it has arrived. */
  receipt?: { reference: string; paid: boolean; gaveUp: boolean; view?: BookingPaymentStatusDto }
}

/** Watches the payment they came back from until it settles, and says what is happening. */
function usePaymentReturn(token: string, reference: string | null): Payment {
  const queryClient = useQueryClient()
  const [payment, setPayment] = useState<Payment>({
    message: null,
    open: reference !== null,
    ...(reference ? { receipt: { reference, paid: false, gaveUp: false } } : {}),
  })

  useEffect(() => {
    if (!reference) return
    let stopped = false
    let timer: ReturnType<typeof setTimeout>
    const started = Date.now()
    const finish = async (message: string | null, open = false, paid?: BookingPaymentStatusDto) => {
      // A refresh later must not start checking an old payment again.
      window.history.replaceState(null, "", window.location.pathname)
      await queryClient.invalidateQueries({ queryKey: ["booking", token] })
      setPayment({ message, open, ...(paid ? { receipt: { reference, paid: true, gaveUp: false, view: paid } } : {}) })
    }
    const check = async () => {
      const res = await publicApiFetch<BookingPaymentStatusDto>(`bookings/${encodeURIComponent(token)}/payments/${encodeURIComponent(reference)}`)
      if (stopped) return
      if (res.ok && res.data.status === "success") return finish(null, false, res.data)
      if (res.ok && res.data.status === "failed") return finish("The payment didn't go through and nothing was charged. You can try again.")
      if (res.ok && res.data.status === "review") return finish("We're checking your payment and will email you. Please don't pay again.", true)
      if (!res.ok && res.status === 404) return finish(null)
      if (Date.now() - started > POLL_FOR_MS) {
        return setPayment({ message: "Your payment is taking longer than usual to confirm. We'll email you when it does. Please don't pay again.", open: true, receipt: { reference, paid: false, gaveUp: true, view: res.ok ? res.data : undefined } })
      }
      if (res.ok) setPayment({ message: null, open: true, receipt: { reference, paid: false, gaveUp: false, view: res.data } })
      timer = setTimeout(() => void check(), POLL_MS)
    }
    void check()
    return () => {
      stopped = true
      clearTimeout(timer)
    }
  }, [token, reference, queryClient])

  return payment
}

function Pay({ api, booking: b, refresh }: { api: string; booking: PublicBookingDto; refresh: () => Promise<unknown> }) {
  const [email, setEmail] = useState("")
  const [error, setError] = useState<string | null>(null)
  const [opening, setOpening] = useState(false)

  // Coming back with the browser's Back button can restore this page mid-"Opening…".
  useEffect(() => {
    const reset = () => setOpening(false)
    window.addEventListener("pageshow", reset)
    return () => window.removeEventListener("pageshow", reset)
  }, [])

  async function pay() {
    setOpening(true)
    setError(null)
    const res = await publicApiFetch<{ authorizationUrl: string }>(`${api}/checkout`, {
      method: "POST",
      body: JSON.stringify(b.needsEmail ? { email: email.trim() } : {}),
    })
    if (res.ok) return window.location.assign(res.data.authorizationUrl)
    setError(res.message)
    setOpening(false)
    void refresh()
  }

  return (
    <Section title="Payment">
      <form
        className="grid gap-4"
        onSubmit={(e) => {
          e.preventDefault()
          void pay()
        }}
      >
        {b.needsEmail ? (
          <div className="grid gap-1.5">
            <Label htmlFor="booking-email">Email for your receipt</Label>
            <Input id="booking-email" type="email" inputMode="email" autoComplete="email" required className="h-11 text-base" value={email} onChange={(e) => setEmail(e.target.value)} />
          </div>
        ) : null}
        <Button type="submit" size="lg" className="h-12 text-base" loading={opening} loadingText="Opening payment…">Pay {formatKes(b.dueKes)}</Button>
        <p className="text-sm text-muted-foreground">M-Pesa or card, on Paystack&rsquo;s secure page.</p>
        <Problem>{error}</Problem>
      </form>
    </Section>
  )
}

function Artwork({ api, booking: b, refresh }: { api: string; booking: PublicBookingDto; refresh: () => Promise<unknown> }) {
  const input = useRef<HTMLInputElement>(null)
  const [busy, setBusy] = useState(false)
  const [note, setNote] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)

  async function run(work: () => Promise<string | null>) {
    setBusy(true)
    setError(null)
    setNote(null)
    try {
      setNote(await work())
    } catch (e) {
      setError(e instanceof Error ? e.message : "Something went wrong. Try again.")
    } finally {
      await refresh()
      setBusy(false)
    }
  }
  async function send<T>(path: string, init: RequestInit): Promise<T> {
    const res = await publicApiFetch<T>(`${api}${path}`, init)
    if (!res.ok) throw new Error(res.message)
    return res.data
  }
  const upload = (file: File) =>
    run(async () => {
      if (file.size > MAX_CREATIVE_BYTES) throw new Error(`That file is too big. Keep it under ${Math.floor(MAX_CREATIVE_BYTES / 1024 / 1024)}MB.`)
      const ticket = await send<MediaUploadTicketDto>("/uploads", { method: "POST", body: JSON.stringify({ contentType: file.type, sizeBytes: file.size }) })
      const stored = await sendToStorage(ticket, file)
      const { warning } = await send<{ warning: string | null }>("/creatives", { method: "POST", body: JSON.stringify({ ...stored, slot: "all" }) })
      return warning ?? "Added."
    })

  return (
    <Section title="Artwork">
      {b.canUpload ? (
        <ul className="grid gap-1 text-sm text-muted-foreground">
          {specsForFormat(b.format as CampaignFormat).map((s) => (
            <li key={s.format}>
              <span className="font-medium text-foreground">{s.label}:</span> {s.recommendedWidthPx} x {s.recommendedHeightPx} pixels ({s.aspectLabel})
            </li>
          ))}
          <li>{CREATIVE_FORMATS_LABEL}, up to {Math.floor(MAX_CREATIVE_BYTES / 1024 / 1024)}MB.</li>
        </ul>
      ) : null}

      {b.files.length > 0 ? (
        <ul className="divide-y rounded-lg border">
          {b.files.map((f) => (
            <li key={f.id} className="flex min-h-12 items-center justify-between gap-3 px-3 text-sm">
              <span className="min-w-0 truncate" title={f.name}>{f.name}</span>
              {f.removable ? (
                <Button variant="ghost" size="icon" className="size-11" disabled={busy} aria-label={`Remove ${f.name}`} onClick={() => void run(async () => { await send(`/creatives/${f.id}`, { method: "DELETE" }); return "Removed." })}>
                  <Trash2 aria-hidden />
                </Button>
              ) : null}
            </li>
          ))}
        </ul>
      ) : null}

      {b.canUpload ? (
        <>
          {b.missingArtwork.length > 0 ? <p className="text-sm">Still needed: {b.missingArtwork.join(", ")}</p> : null}
          <input
            ref={input}
            type="file"
            className="sr-only"
            tabIndex={-1}
            aria-label="Artwork file"
            accept={CREATIVE_FILE_EXTENSIONS.join(",")}
            onChange={(e) => {
              const file = e.target.files?.[0]
              e.target.value = ""
              if (file) void upload(file)
            }}
          />
          <Button variant="outline" size="lg" className="h-12 text-base" loading={busy} loadingText="Working…" onClick={() => input.current?.click()}>
            {b.files.length > 0 ? "Add another file" : "Add artwork"}
          </Button>
          <p className="text-sm text-muted-foreground">
            Prefer email? Send the files to <a className="underline underline-offset-4" href={`mailto:${SUPPORT_EMAIL}?subject=${encodeURIComponent(`Artwork for ${b.campaignName}`)}`}>{SUPPORT_EMAIL}</a> and we&rsquo;ll add them.
          </p>
        </>
      ) : null}
      <p role="status" className="text-sm empty:hidden">{note}</p>
      <Problem>{error}</Problem>
    </Section>
  )
}

function Account({ api }: { api: string }) {
  const [state, setState] = useState<"idle" | "sending" | "sent">("idle")
  const [error, setError] = useState<string | null>(null)
  async function ask() {
    setState("sending")
    setError(null)
    const res = await publicApiFetch(`${api}/account`, { method: "POST" })
    if (!res.ok) setError(res.message)
    setState(res.ok ? "sent" : "idle")
  }
  return (
    <Section title="Follow your campaign">
      <p className="text-sm text-muted-foreground">Create an account to see reports and receipts. It&rsquo;s optional: your campaign runs either way.</p>
      {state === "sent" ? (
        <p role="status" className="text-sm">Check the inbox this booking was made with. We sent a link to create your account.</p>
      ) : (
        <Button variant="outline" size="lg" className="h-12 text-base" loading={state === "sending"} loadingText="Sending…" onClick={() => void ask()}>Email me a link</Button>
      )}
      <Problem>{error}</Problem>
    </Section>
  )
}
