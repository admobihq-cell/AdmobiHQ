import { Button, Chip, Notice, Sheet, Text, type as typeScale, useUi } from "@workspace/mobile-ui"
import type { AccessTarget } from "@workspace/ops-api-client"
import { nairobiDay, type AccountHistoryDto, type RestrictionKind, type RestrictionResultDto } from "@workspace/ops-contracts"
import {
  ACTION_LABELS,
  confirmMatches,
  isSignInServiceDown,
  PRIVATE_REASON,
  PUBLIC_MESSAGE,
  restrictionFacts,
  sawRestriction,
  SIGN_IN_DOWN_HELP,
} from "@workspace/ops-contracts/account-control-ui"
import { SECOND_PRESS_MS } from "@workspace/ops-contracts/campaign-change-format"
import * as Clipboard from "expo-clipboard"
import { useState } from "react"
import { View } from "react-native"

import { ConfirmField, ControlProblem, WordsField } from "@/components/access/control-bits"
import { useControl } from "@/components/access/use-control"
import { DateField } from "@/components/ui/date-field"

const DAY_MS = 86_400_000

/** Ban, suspend or hold payouts. Mount it to open it: closing forgets what was typed. */
export function RestrictSheet({
  target,
  kind,
  before,
  onClose,
  onDone,
}: {
  target: AccessTarget
  kind: RestrictionKind
  /** What the page showed when this opened, to tell a new restriction from an old one. */
  before: Pick<AccountHistoryDto, "restrictions">
  onClose: () => void
  /** Null when the answer was lost, but the restriction is there. */
  onDone: (result: RestrictionResultDto | null) => void | Promise<unknown>
}) {
  const ui = useUi()
  const control = useControl()
  const [openedAt] = useState(() => Date.now())
  const [tomorrow] = useState(() => nairobiDay(new Date(Date.now() + DAY_MS)))
  const [reason, setReason] = useState("")
  const [message, setMessage] = useState("")
  const [endsOn, setEndsOn] = useState("")
  const [typed, setTyped] = useState("")
  const [copied, setCopied] = useState(false)

  const isHold = kind === "payout_hold"
  const isOrg = target.subject === "org"
  const facts = restrictionFacts(target.subject, kind)
  const signInDown = target.name === null || isSignInServiceDown(control.error)
  // Only a ban has this way round.
  const userId = signInDown && kind === "ban" && !isOrg ? target.id : null
  const ready =
    reason.trim().length >= 3 &&
    (isHold || message.trim().length >= 3) &&
    (kind !== "suspend" || (endsOn === "" ? isOrg : endsOn >= tomorrow)) &&
    confirmMatches(typed, target.name ?? target.id, userId)

  const submit = () => {
    if (!ready || control.recheck || Date.now() - openedAt < SECOND_PRESS_MS) return
    const confirm = typed.trim()
    control.run({
      send: () =>
        target.restrict(
          // A hold is confirmed here only: the API needs no name for it.
          kind === "payout_hold"
            ? { kind, reason: reason.trim() }
            : kind === "ban"
              ? { kind, reason: reason.trim(), publicMessage: message.trim(), confirm }
              : { kind, reason: reason.trim(), publicMessage: message.trim(), confirm, endsOn: endsOn || null },
        ),
      read: target.read,
      seen: sawRestriction(before, kind),
      onDone,
    })
  }

  return (
    <Sheet
      visible
      onClose={() => {
        if (!control.busy) onClose()
      }}
      title={`${isHold ? "Hold payouts to" : ACTION_LABELS[kind]} ${target.name ?? "this person"}`}
      footer={
        <>
          <Button kind="danger" label={ACTION_LABELS[kind]} loading={control.busy} disabled={!ready || !!control.recheck} onPress={submit} />
          <Button kind="text" label="Cancel" disabled={control.busy} onPress={onClose} />
        </>
      }
    >
      <Text style={typeScale.body}>{facts.happens}</Text>
      <Notice tone="neutral" icon="info" title="What keeps working" detail={facts.keeps} />
      {signInDown && kind === "ban" ? (
        <View style={{ gap: 8 }} accessibilityLiveRegion="polite">
          <Notice tone="review" title={SIGN_IN_DOWN_HELP} detail={`User id: ${target.id}`} />
          <Button kind="secondary" size="medium" icon={copied ? "check" : "copy"} label={copied ? "Copied" : "Copy user id"} onPress={() => void Clipboard.setStringAsync(target.id).then(() => setCopied(true))} />
        </View>
      ) : null}
      <WordsField {...PRIVATE_REASON} value={reason} onChange={setReason} maxLength={1000} disabled={control.busy} />
      {isHold ? null : <WordsField {...PUBLIC_MESSAGE} value={message} onChange={setMessage} maxLength={500} disabled={control.busy} />}
      {kind === "suspend" ? (
        <View style={{ gap: 8 }}>
          <DateField label={isOrg ? "First day they can work again (optional)" : "First day they’re allowed back"} value={endsOn} onChange={setEndsOn} min={tomorrow} disabled={control.busy} />
          {isOrg ? (
            <>
              <Text style={{ ...typeScale.meta, color: ui.muted }}>Without a day they stay suspended until someone lifts it.</Text>
              {endsOn ? (
                <View style={{ flexDirection: "row" }}>
                  <Chip label="Remove the day" onPress={() => setEndsOn("")} disabled={control.busy} />
                </View>
              ) : null}
            </>
          ) : null}
        </View>
      ) : null}
      <ConfirmField name={target.name} userId={userId} value={typed} onChange={setTyped} disabled={control.busy} />
      <ControlProblem control={control} />
    </Sheet>
  )
}
