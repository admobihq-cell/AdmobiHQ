"use client"

import { useState } from "react"
import type { AccessTarget } from "@workspace/ops-api-client"
import type { AccountRestrictionDto } from "@workspace/ops-contracts"
import { confirmMatches, LIFT_LABELS, liftFacts, sawLift } from "@workspace/ops-contracts/account-control-ui"

import { Button } from "@workspace/ui/components/button"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@workspace/ui/components/dialog"
import { useConfirmStep } from "@workspace/ui/hooks/use-confirm-step"
import { ConfirmField, ControlProblem } from "@/components/access/control-bits"
import { useControl } from "@/components/access/use-control"

/** Ends a restriction early. Mount it to open it. */
export function LiftDialog({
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
  const control = useControl()
  const step = useConfirmStep()
  const [typed, setTyped] = useState("")
  const isHold = restriction.kind === "payout_hold"
  const ready = isHold || (target.name !== null && confirmMatches(typed, target.name))

  return (
    <Dialog open onOpenChange={(open) => !open && !control.busy && onClose()}>
      <DialogContent className="max-h-[calc(100dvh-2rem)] overflow-y-auto sm:max-w-md" showCloseButton={!control.busy} {...step.contentProps}>
        <form
          className="grid gap-4"
          onSubmit={(event) => {
            event.preventDefault()
            if (!ready || control.recheck || step.tooSoon()) return
            control.run({
              send: () => target.lift(restriction.id, isHold ? {} : { confirm: typed.trim() }),
              read: target.read,
              seen: sawLift(restriction.id),
              onDone,
            })
          }}
        >
          <DialogHeader>
            <DialogTitle className="pr-8 [overflow-wrap:anywhere]">
              {LIFT_LABELS[restriction.kind]}
              {target.name ? `: ${target.name}` : ""}
            </DialogTitle>
            <DialogDescription>{liftFacts(target.subject, restriction.kind, target.deleted)}</DialogDescription>
          </DialogHeader>
          <p className="whitespace-pre-line text-sm [overflow-wrap:anywhere]">
            <span className="font-medium">Why it was placed: </span>
            {restriction.reason}
          </p>
          {isHold ? null : <ConfirmField name={target.name} value={typed} onChange={setTyped} disabled={control.busy} />}
          <ControlProblem control={control} />
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose} disabled={control.busy}>
              Cancel
            </Button>
            <Button type="submit" disabled={!ready || !!control.recheck} loading={control.busy} loadingText="Saving…">
              {LIFT_LABELS[restriction.kind]}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
