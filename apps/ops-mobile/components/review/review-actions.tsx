import { Button, Chip, Notice, Sheet, Text, type as typeScale, useUi } from "@workspace/mobile-ui"
import type { UseMutationResult } from "@tanstack/react-query"
import { useState } from "react"
import { View } from "react-native"

import { Field, Label } from "@/components/ui"
import { ApiErrorBanner } from "@/components/ui/api-error-banner"
import { formatOpsError } from "@/lib/format-error"
import { API_URL } from "@/lib/ops-client"

export type ReviewInput = { decision: "approved" | "rejected" | "changes_requested"; reason?: string }

type Asking = "approve" | "reject" | "changes" | "unapprove"

const TITLE: Record<Asking, string> = {
  approve: "Approve this?",
  reject: "Reject",
  changes: "Request changes",
  unapprove: "Unapprove",
}

/** Whether there is anything left to decide. Without it a screen has no footer. */
export const canDecide = (status: string) => status === "submitted" || status === "approved"

/**
 * The buttons under anything waiting for a decision, and the sheets they open. Everything but an
 * approval needs a reason, and the other side reads it word for word. Unapproving sends it back for
 * changes, as on the web.
 */
export function ReviewActions({
  status,
  name,
  reader,
  approving,
  quickReasons,
  review,
  noApproval,
  unapproveWarning,
}: {
  status: string
  name: string
  /** Who reads the reason. */
  reader: "advertiser" | "driver"
  /** What approving sets in motion. */
  approving: string
  /** A short word for the chip, and the sentence it puts in the box. */
  quickReasons: { label: string; text: string }[]
  review: UseMutationResult<unknown, Error, ReviewInput>
  /** Why approving is turned off. */
  noApproval?: string
  /** What to know before undoing an approval. */
  unapproveWarning?: string
}) {
  const ui = useUi()
  const [asking, setAsking] = useState<Asking | null>(null)
  const [reason, setReason] = useState("")
  const busy = review.isPending

  const ask = (next: Asking) => {
    review.reset()
    setReason("")
    setAsking(next)
  }
  const close = () => {
    if (!busy) setAsking(null)
  }
  const send = () => {
    if (!asking || busy) return
    const text = reason.trim()
    if (asking === "approve" ? !!noApproval : !text) return
    review.mutate(
      asking === "approve" ? { decision: "approved" } : { decision: asking === "reject" ? "rejected" : "changes_requested", reason: text },
      { onSuccess: () => setAsking(null) },
    )
  }

  return (
    <>
      {status === "submitted" ? (
        <>
          <Button label="Reject" kind="dangerSoft" onPress={() => ask("reject")} />
          <Button label="Request changes" kind="secondary" style={{ flex: 1 }} onPress={() => ask("changes")} />
          <Button label="Approve" disabled={!!noApproval} accessibilityHint={noApproval} onPress={() => ask("approve")} />
        </>
      ) : (
        <Button label="Unapprove" kind="dangerSoft" style={{ flex: 1 }} onPress={() => ask("unapprove")} />
      )}
      <Sheet
        visible={asking !== null}
        onClose={close}
        title={asking ? TITLE[asking] : ""}
        footer={
          <>
            <Button
              sends
              label={asking === "approve" ? "Approve" : `Send to ${reader}`}
              kind={asking === "reject" || asking === "unapprove" ? "danger" : "primary"}
              loading={busy}
              disabled={asking !== "approve" && !reason.trim()}
              onPress={send}
            />
            <Button label="Cancel" kind="text" disabled={busy} onPress={close} />
          </>
        }
      >
        <Text style={{ ...typeScale.body, color: ui.muted }}>{name}</Text>
        {review.error ? <ApiErrorBanner message={formatOpsError(review.error, API_URL)} /> : null}
        {asking === "approve" ? (
          <Text style={typeScale.body}>{approving}</Text>
        ) : (
          <>
            {asking === "unapprove" && unapproveWarning ? <Notice tone="review" icon="alert-triangle" title={unapproveWarning} /> : null}
            <Notice tone="review" icon="info" title={`The ${reader} will see this reason word for word. Keep it clear and kind.`} />
            {asking === "changes" ? (
              <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
                {quickReasons.map((quick) => (
                  <Chip
                    key={quick.label}
                    label={quick.label}
                    selected={reason.includes(quick.text)}
                    disabled={busy}
                    onPress={() =>
                      setReason((now) => (now.includes(quick.text) ? now.replace(quick.text, "").trim() : [now.trim(), quick.text].filter(Boolean).join(" ")))
                    }
                  />
                ))}
              </View>
            ) : null}
            <View>
              <Label>Reason</Label>
              <Field
                value={reason}
                onChangeText={setReason}
                placeholder={asking === "changes" ? "What needs to change before this can be approved?" : "Why?"}
                accessibilityLabel="Reason"
                autoCapitalize="sentences"
                multiline
                editable={!busy}
              />
            </View>
          </>
        )}
      </Sheet>
    </>
  )
}
