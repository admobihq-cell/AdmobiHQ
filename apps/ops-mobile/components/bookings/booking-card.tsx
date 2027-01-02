import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { Button, Card, CardHeader, Divided, IconButton, InfoRow, Notice, Pill, Row, Sheet, Text, type as typeScale, useUi } from "@workspace/mobile-ui"
import { OpsApiError } from "@workspace/ops-api-client"
import {
  BOOKING_PAYMENT_METHODS,
  BOOKING_STAGE_LABELS,
  HOLD_DAYS,
  HOLD_DAY_OPTIONS,
  bookingArtworkCheck,
  bookingPaymentSchema,
  createInFlightGuard,
  formatDateTime,
  formatKes,
  formatLabel,
  moneyOutcomeUnknown,
  type BookingPaymentInput,
  type CampaignDto,
  type OpsBookingDto,
} from "@workspace/ops-contracts"
import { useRouter } from "expo-router"
import { useMemo, useState } from "react"
import { View } from "react-native"

import { TypedField } from "@/components/bookings/booking-fields"
import { ShareLink, shareBookingLink } from "@/components/bookings/share-link"
import { BOOKING_STAGE_TONE } from "@/components/bookings/stage"
import { MediaPickerSheet } from "@/components/media/media-picker-sheet"
import { PickerField } from "@/components/finances/picker-field"
import { ApiErrorBanner } from "@/components/ui/api-error-banner"
import { ConfirmDialog } from "@/components/ui/confirm-dialog"
import { formatOpsError } from "@/lib/format-error"
import { API_URL, useCan, useOpsClient } from "@/lib/ops-client"
import { pickArtwork, sizeProblem } from "@/lib/pick-artwork"
import { OPS_MEDIA_KEY } from "@/lib/use-ops-media"

const EDITABLE = new Set(["draft", "changes_requested"])
type Result = { text: string; ok: boolean }

/** Everything ops can do for a campaign they booked, on its detail screen. */
export function BookingCard({ campaign }: { campaign: CampaignDto }) {
  const client = useOpsClient()
  const router = useRouter()
  const queryClient = useQueryClient()
  const canRecordPayment = useCan()(["finances"])
  const id = campaign.id
  const query = useQuery({ queryKey: ["campaigns", "booking", id], queryFn: () => client.bookings.get(id) })
  const [open, setOpen] = useState<"pay" | "hold" | "cancel" | "media" | null>(null)
  const [link, setLink] = useState<{ url: string; email: string | null } | null>(null)
  const [result, setResult] = useState<Result | null>(null)
  const refresh = () => queryClient.invalidateQueries({ queryKey: ["campaigns"] })

  // One at a time. `run` says how it went, or null when there is nothing to say.
  const action = useMutation({
    mutationFn: (job: { key: string; run: () => Promise<Result | null> }) => job.run(),
    onMutate: () => setResult(null),
    onSuccess: (said) => {
      if (said) setResult(said)
    },
    onError: (failure) => setResult({ text: formatOpsError(failure, API_URL), ok: false }),
    onSettled: () => void refresh(),
  })
  const act = (key: string, run: () => Promise<Result | null>) => {
    if (!action.isPending) action.mutate({ key, run })
  }
  const busy = (key: string) => ({ loading: action.isPending && action.variables.key === key, disabled: action.isPending })

  const booking = query.data
  if (!booking) return query.error ? <ApiErrorBanner message={formatOpsError(query.error, API_URL)} onRetry={() => void query.refetch()} /> : null

  const editable = EDITABLE.has(campaign.status)
  const ready = editable && booking.dueKes === 0 && booking.missingArtwork.length === 0
  // A link made before the email changed no longer works.
  const url = link && link.email === booking.email ? link.url : null
  return (
    <Card flush>
      <CardHeader title="Booked for a customer" />
      <View style={{ paddingHorizontal: 14, paddingBottom: 6, flexDirection: "row" }}>
        <Pill label={BOOKING_STAGE_LABELS[booking.stage]} tone={BOOKING_STAGE_TONE[booking.stage]} />
      </View>
      <Divided>
        <InfoRow label="Still to pay" value={booking.dueKes ? formatKes(booking.dueKes) : booking.funded ? "Paid" : "Nothing"} />
        {booking.holdUntil ? <InfoRow label="Space held until" value={formatDateTime(booking.holdUntil)} /> : null}
        <InfoRow label="Artwork missing" value={booking.missingArtwork.join(", ") || "None"} />
        <InfoRow label="Account" value={booking.noAccount ? "Not created yet" : "Yes"} />
        <InfoRow label="Booked by" value={booking.bookedBy ?? "Not known"} />
        {booking.files.map((file) => (
          <Row
            key={file.id}
            title={file.name}
            detail={file.addedBy ?? undefined}
            trailing={
              editable ? (
                <IconButton
                  sends
                  icon="trash-2"
                  label={`Remove ${file.name}`}
                  disabled={action.isPending}
                  onPress={() => act("file", () => client.bookings.removeArtwork(id, file.id).then(() => ({ text: "Artwork removed", ok: true })))}
                />
              ) : undefined
            }
          />
        ))}
      </Divided>

      {booking.stage === "cancelled" && !result ? null : (
        <View style={{ padding: 14, gap: 8 }}>
          {result ? <Notice tone={result.ok ? "good" : "bad"} icon={result.ok ? "check" : "alert-circle"} title={result.text} onPress={() => setResult(null)} /> : null}
          {booking.stage === "cancelled" ? null : (
            <>
              {ready ? (
                <Button sends size="medium" label="Send to review" {...busy("submit")} onPress={() => act("submit", () => client.bookings.submit(id).then(() => ({ text: "Sent to review", ok: true })))} />
              ) : null}
              {url ? (
                <ShareLink campaign={campaign.name} url={url} />
              ) : (
                <Button
                  sends
                  size="medium"
                  kind="secondary"
                  icon="share-2"
                  label="Share link"
                  {...busy("link")}
                  onPress={() =>
                    act("link", async () => {
                      const made = await client.bookings.link(id, false)
                      setLink({ url: made.url, email: booking.email })
                      void shareBookingLink(campaign.name, made.url)
                      return null
                    })
                  }
                />
              )}
              {booking.email ? (
                <Button sends size="medium" kind="secondary" icon="mail" label="Resend email" {...busy("email")} onPress={() => act("email", () => client.bookings.link(id, true).then(() => ({ text: `Link sent to ${booking.email}`, ok: true })))} />
              ) : null}
              {editable && !booking.funded && canRecordPayment ? <Button size="medium" kind="secondary" icon="credit-card" label="Record payment" disabled={action.isPending} onPress={() => setOpen("pay")} /> : null}
              {editable ? (
                <Button
                  sends
                  size="medium"
                  kind="secondary"
                  icon="image"
                  label="Add artwork"
                  {...busy("artwork")}
                  onPress={() =>
                    act("artwork", async () => {
                      const [file] = await pickArtwork()
                      if (!file) return null
                      const tooBig = sizeProblem(file)
                      if (tooBig) return { text: tooBig, ok: false }
                      const { warning } = await client.bookings.addArtwork(id, file)
                      return { text: warning ?? "Artwork added", ok: !warning }
                    })
                  }
                />
              ) : null}
              {editable ? <Button size="medium" kind="secondary" icon="folder" label="Add from the Media Manager" disabled={action.isPending} onPress={() => setOpen("media")} /> : null}
              {campaign.status === "draft" ? (
                <Button size="medium" kind="secondary" icon="clock" label={booking.stage === "hold_lapsed" ? "Hold again" : "Change hold"} disabled={action.isPending} onPress={() => setOpen("hold")} />
              ) : null}
              {editable ? <Button size="medium" kind="secondary" icon="edit-2" label="Edit booking" disabled={action.isPending} onPress={() => router.push(`/(ops)/campaigns/edit-booking/${id}` as never)} /> : null}
              {booking.canCancel ? <Button size="medium" kind="dangerSoft" label="Cancel booking" {...busy("cancel")} onPress={() => setOpen("cancel")} /> : null}
            </>
          )}
        </View>
      )}

      {open === "media" ? (
        <ArtworkSheet
          campaign={campaign}
          onClose={() => setOpen(null)}
          onDone={(said) => {
            setResult(said)
            setOpen(null)
            void refresh()
          }}
        />
      ) : null}
      {open === "pay" ? <PaymentSheet booking={booking} onClose={() => setOpen(null)} onDone={(said) => { setResult(said); setOpen(null) }} onSettled={() => void refresh()} /> : null}
      <HoldSheet
        visible={open === "hold"}
        onClose={() => setOpen(null)}
        onSave={(holdDays) => {
          setOpen(null)
          act("hold", () => client.bookings.update(id, { holdDays }).then(() => ({ text: "Hold updated", ok: true })))
        }}
      />
      <ConfirmDialog
        sends
        visible={open === "cancel"}
        title="Cancel this booking?"
        message={`The space is released, the customer's link stops working and we tell them.${booking.funded ? " What they paid stays in their balance for you to refund or use." : ""}`}
        confirmLabel="Cancel booking"
        cancelLabel="Keep it"
        destructive
        onConfirm={() => {
          setOpen(null)
          act("cancel", () => client.bookings.cancel(id).then(() => ({ text: "Booking cancelled", ok: true })))
        }}
        onCancel={() => setOpen(null)}
      />
    </Card>
  )
}

/** Copies a file of ours to the customer: theirs stays when ours is changed or deleted. */
function ArtworkSheet({ campaign, onClose, onDone }: { campaign: CampaignDto; onClose: () => void; onDone: (said: Result) => void }) {
  const client = useOpsClient()
  const queryClient = useQueryClient()
  const guard = useMemo(() => createInFlightGuard(), [])
  const add = useMutation({
    networkMode: "always",
    mutationFn: (opsMediaId: number) => client.bookings.addArtworkFromMedia(campaign.id, opsMediaId),
    onSuccess: ({ warning }) => onDone({ text: warning ?? "Artwork added", ok: !warning }),
    onSettled: () => {
      guard.finish()
      void queryClient.invalidateQueries({ queryKey: OPS_MEDIA_KEY })
      // After an error too: it may be there, with only the answer lost.
      void queryClient.invalidateQueries({ queryKey: ["campaigns"] })
    },
  })
  return (
    <MediaPickerSheet
      title="Add artwork"
      check={(asset) => bookingArtworkCheck(campaign, asset)}
      pendingId={add.isPending ? add.variables : null}
      problem={add.error ? formatOpsError(add.error, API_URL) : null}
      onPick={(asset) => {
        if (guard.tryStart()) add.mutate(asset.id)
      }}
      onClose={onClose}
    />
  )
}

function HoldSheet({ visible, onClose, onSave }: { visible: boolean; onClose: () => void; onSave: (days: number) => void }) {
  const ui = useUi()
  const [days, setDays] = useState(String(HOLD_DAYS.default))
  return (
    <Sheet
      visible={visible}
      onClose={onClose}
      title="Hold the space"
      footer={
        <>
          <Button sends label="Save" onPress={() => onSave(Number(days))} />
          <Button label="Cancel" kind="text" onPress={onClose} />
        </>
      }
    >
      <Text style={{ ...typeScale.meta, color: ui.muted }}>Counts from now, and never past the day the campaign starts.</Text>
      <PickerField label="Hold for" placeholder="Choose" options={HOLD_DAY_OPTIONS} value={days} onSelect={setDays} />
    </Sheet>
  )
}

/** Bank, paybill or cash money finance has seen arrive. */
function PaymentSheet({ booking, onClose, onDone, onSettled }: { booking: OpsBookingDto; onClose: () => void; onDone: (said: Result) => void; onSettled: () => void }) {
  const ui = useUi()
  const client = useOpsClient()
  const guard = useMemo(() => createInFlightGuard(), [])
  const [amount, setAmount] = useState(String(booking.dueKes))
  const [method, setMethod] = useState<BookingPaymentInput["method"]>("bank")
  const [reference, setReference] = useState("")
  const [problem, setProblem] = useState<string | null>(null)
  const record = useMutation({
    mutationFn: (body: BookingPaymentInput) => client.bookings.recordPayment(booking.id, body),
    onSuccess: (r) =>
      onDone(
        r.funded
          ? { text: "Recorded. The booking is paid for.", ok: true }
          : r.spaceProblem
            ? { text: `Recorded as credit, but it isn't booked: ${r.spaceProblem}`, ok: false }
            : { text: `Recorded. ${formatKes(r.dueKes)} still to pay.`, ok: true },
      ),
    onError: (failure) =>
      setProblem(
        moneyOutcomeUnknown(failure instanceof OpsApiError ? failure.status : null)
          ? "We didn't get an answer. Try again with the same reference: it can't be recorded twice."
          : formatOpsError(failure, API_URL),
      ),
    onSettled: () => {
      guard.finish()
      onSettled()
    },
  })
  const busy = record.isPending
  const submit = () => {
    const amountKes = Number(amount.replace(/[,\s]/g, ""))
    if (!(amountKes > 0)) return setProblem("Enter the amount that arrived")
    const parsed = bookingPaymentSchema.safeParse({ amountKes, method, reference })
    if (!parsed.success) return setProblem("Enter the bank or M-Pesa reference")
    if (!guard.tryStart()) return
    setProblem(null)
    record.mutate(parsed.data)
  }
  return (
    <Sheet
      showAmounts
      visible
      onClose={() => {
        if (!busy) onClose()
      }}
      title="Record a payment"
      footer={
        <>
          {problem ? <Notice title={problem} /> : null}
          <Button sends label="Record payment" loading={busy} onPress={submit} />
          <Button label="Cancel" kind="text" disabled={busy} onPress={onClose} />
        </>
      }
    >
      <Text style={{ ...typeScale.meta, color: ui.muted }}>Only for money you have seen arrive. It is audited and can&rsquo;t be edited afterwards.</Text>
      <TypedField label="Amount in KES" keyboardType="decimal-pad" value={amount} onChangeText={setAmount} editable={!busy} />
      <PickerField
        label="Paid by"
        placeholder="Choose"
        options={BOOKING_PAYMENT_METHODS.map((m) => ({ value: m, label: m === "mpesa" ? "M-Pesa" : formatLabel(m) }))}
        value={method}
        onSelect={(next) => setMethod(next as BookingPaymentInput["method"])}
        disabled={busy}
      />
      <TypedField label="Reference" placeholder="Bank or M-Pesa code" autoCapitalize="characters" value={reference} onChangeText={setReference} editable={!busy} />
    </Sheet>
  )
}
