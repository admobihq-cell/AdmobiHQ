import { Button, Sheet, Text, type as typeScale, useUi } from "@workspace/mobile-ui"
import type { AccessTarget } from "@workspace/ops-api-client"
import type { AccountRestrictionDto } from "@workspace/ops-contracts"
import { confirmMatches, LIFT_LABELS, liftFacts, sawLift } from "@workspace/ops-contracts/account-control-ui"
import { SECOND_PRESS_MS } from "@workspace/ops-contracts/campaign-change-format"
import { useState } from "react"

import { ConfirmField, ControlProblem } from "@/components/access/control-bits"
import { useControl } from "@/components/access/use-control"

/** Ends a restriction early. Mount it to open it. */
export function LiftSheet({
  target,
  restriction,
  onClose,
  onDone,
}: {
  target: AccessTarget
  restriction: Pick<AccountRestrictionDto, "id" | "kind" | "reason">
  onClose: () => void
  onDone: () => void | Promise<unknown>
}) {
  const ui = useUi()
  const control = useControl()
  const [openedAt] = useState(() => Date.now())
  const [typed, setTyped] = useState("")
  const isHold = restriction.kind === "payout_hold"
  const ready = isHold || (target.name !== null && confirmMatches(typed, target.name))
  const submit = () => {
    if (!ready || control.recheck || Date.now() - openedAt < SECOND_PRESS_MS) return
    control.run({
      send: () => target.lift(restriction.id, isHold ? {} : { confirm: typed.trim() }),
      read: target.read,
      seen: sawLift(restriction.id),
      onDone,
    })
  }
  return (
    <Sheet
      visible
      onClose={() => {
        if (!control.busy) onClose()
      }}
      title={`${LIFT_LABELS[restriction.kind]}${target.name ? `: ${target.name}` : ""}`}
      footer={
        <>
          <Button sends label={LIFT_LABELS[restriction.kind]} loading={control.busy} disabled={!ready || !!control.recheck} onPress={submit} />
          <Button kind="text" label="Cancel" disabled={control.busy} onPress={onClose} />
        </>
      }
    >
      <Text style={typeScale.body}>{liftFacts(target.subject, restriction.kind, target.deleted)}</Text>
      <Text style={{ ...typeScale.body, color: ui.muted }}>{`Why it was placed: ${restriction.reason}`}</Text>
      {isHold ? null : <ConfirmField name={target.name} value={typed} onChange={setTyped} disabled={control.busy} />}
      <ControlProblem control={control} />
    </Sheet>
  )
}
