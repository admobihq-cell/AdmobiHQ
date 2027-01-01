import { useRef, useState } from "react"
import { Button, EDGE, IconButton, Notice, Sheet, Text, type as typeScale, useUi } from "@workspace/mobile-ui"
import { View } from "react-native"
import { bulkReviewSummary, createInFlightGuard, suspendedNote, type BulkReviewResult } from "@workspace/ops-contracts"

import { Field, Label } from "@/components/ui"
import { formatOpsError } from "@/lib/format-error"
import { API_URL } from "@/lib/ops-client"

type Decision = "approve" | "reject"

/**
 * The bar that appears while rows are selected on a review queue: the count, Approve and Reject.
 * Both go through a confirm that states the count; Reject needs one reason, shown to every row it
 * applies to (the web rule). `noun` is "campaigns" or "applications".
 */
export function SelectionBar({
  count,
  noun,
  suspended = 0,
  onApprove,
  onReject,
  onClear,
  onDone,
}: {
  count: number
  noun: string
  /** How many of them belong to a suspended organization, which can't be approved. */
  suspended?: number
  onApprove: () => Promise<BulkReviewResult>
  onReject: (reason: string) => Promise<BulkReviewResult>
  onClear: () => void
  /** Called with the banner text ("2 approved, 1 skipped (not in review)") once the batch has been sent. */
  onDone: (summary: string, ok: boolean) => void
}) {
  const ui = useUi()
  const [open, setOpen] = useState<Decision | null>(null)
  const [reason, setReason] = useState("")
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  // A second tap lands before `busy` re-renders: the latch is synchronous, so a batch is never sent twice.
  const guard = useRef(createInFlightGuard()).current

  const close = () => {
    if (busy) return
    setOpen(null)
    setReason("")
    setError(null)
  }

  const run = async () => {
    if (!open || !guard.tryStart()) return
    const decision = open === "approve" ? "approved" : "rejected"
    setBusy(true)
    setError(null)
    try {
      const result = open === "approve" ? await onApprove() : await onReject(reason.trim())
      setOpen(null)
      setReason("")
      onDone(bulkReviewSummary(decision, result), result.updated.length > 0)
    } catch (e) {
      setError(formatOpsError(e, API_URL))
    } finally {
      guard.finish()
      setBusy(false)
    }
  }

  const note = open === "approve" ? suspendedNote(count, suspended) : null
  const verb = open === "approve" ? "Approve" : "Reject"
  const canSend = !busy && (open === "approve" ? suspended < count : reason.trim().length > 0)

  return (
    <>
      <View style={{ flexDirection: "row", alignItems: "center", gap: 8, paddingHorizontal: EDGE, paddingVertical: 8 }}>
        <IconButton icon="x" label="Clear selection" onPress={onClear} />
        <Text style={{ ...typeScale.row, flex: 1 }}>{count} selected</Text>
        <Button size="medium" kind="secondary" label="Reject" accessibilityHint={`Rejects ${count} ${noun}`} onPress={() => setOpen("reject")} />
        <Button size="medium" label="Approve" accessibilityHint={`Approves ${count} ${noun}`} onPress={() => setOpen("approve")} />
      </View>

      <Sheet
        visible={open !== null}
        onClose={close}
        title={`${verb} ${count} ${noun}?`}
        footer={
          <>
            <Button kind={open === "reject" ? "danger" : "primary"} label={`${verb} ${count}`} onPress={() => void run()} loading={busy} disabled={!canSend} />
            <Button kind="text" label="Cancel" onPress={close} disabled={busy} />
          </>
        }
      >
        <Text style={{ ...typeScale.body, color: ui.muted }}>
          Only items still in review change; anything already decided is skipped. Each one gets its usual email and notification.
        </Text>
        {note ? <Notice tone="review" title={note} /> : null}
        {open === "reject" ? (
          <View>
            <Label>Reason (shown to each of them)</Label>
            <Field value={reason} onChangeText={setReason} multiline maxLength={2000} style={{ minHeight: 96, textAlignVertical: "top" }} accessibilityLabel="Reason for rejecting" />
          </View>
        ) : null}
        {error ? <Notice title={error} /> : null}
      </Sheet>
    </>
  )
}
