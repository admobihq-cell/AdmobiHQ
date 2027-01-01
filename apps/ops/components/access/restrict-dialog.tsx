"use client"

import { useId, useState } from "react"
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

import { Button } from "@workspace/ui/components/button"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@workspace/ui/components/dialog"
import { Input } from "@workspace/ui/components/input"
import { Label } from "@workspace/ui/components/label"
import { useConfirmStep } from "@workspace/ui/hooks/use-confirm-step"
import { ConfirmField, ControlProblem, WordsField } from "@/components/access/control-bits"
import { useControl } from "@/components/access/use-control"

const DAY_MS = 86_400_000

/** Ban, suspend or hold payouts. Mount it to open it: closing forgets what was typed. */
export function RestrictDialog({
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
  const control = useControl()
  const step = useConfirmStep()
  const endsId = useId()
  const [reason, setReason] = useState("")
  const [message, setMessage] = useState("")
  const [endsOn, setEndsOn] = useState("")
  const [typed, setTyped] = useState("")

  const isHold = kind === "payout_hold"
  const isOrg = target.subject === "org"
  const facts = restrictionFacts(target.subject, kind)
  const [tomorrow] = useState(() => nairobiDay(new Date(Date.now() + DAY_MS)))
  const signInDown = target.name === null || isSignInServiceDown(control.error)
  // Only a ban has this way round.
  const userId = signInDown && kind === "ban" && !isOrg ? target.id : null
  const ready =
    reason.trim().length >= 3 &&
    (isHold || message.trim().length >= 3) &&
    (kind !== "suspend" || (endsOn === "" ? isOrg : endsOn >= tomorrow)) &&
    confirmMatches(typed, target.name ?? target.id, userId)

  const submit = () => {
    if (!ready || control.recheck || step.tooSoon()) return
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
    <Dialog open onOpenChange={(open) => !open && !control.busy && onClose()}>
      <DialogContent className="max-h-[calc(100dvh-2rem)] overflow-y-auto sm:max-w-lg" showCloseButton={!control.busy} {...step.contentProps}>
        <form
          className="grid gap-4"
          onSubmit={(event) => {
            event.preventDefault()
            submit()
          }}
        >
          <DialogHeader>
            <DialogTitle className="pr-8 [overflow-wrap:anywhere]">
              {isHold ? "Hold payouts to" : ACTION_LABELS[kind]} {target.name ?? "this person"}
            </DialogTitle>
            <DialogDescription>{facts.happens}</DialogDescription>
          </DialogHeader>
          <p className="rounded-lg border bg-muted/50 px-3 py-2.5 text-sm">
            <span className="font-medium">What keeps working: </span>
            {facts.keeps}
          </p>

          {signInDown && kind === "ban" ? (
            <p role="status" className="rounded-lg border border-amber-500/40 bg-amber-500/10 px-3 py-2.5 text-sm [overflow-wrap:anywhere]">
              {SIGN_IN_DOWN_HELP} User id: <code className="select-all font-mono text-xs">{target.id}</code>
            </p>
          ) : null}

          <WordsField {...PRIVATE_REASON} value={reason} onChange={setReason} maxLength={1000} disabled={control.busy} />
          {isHold ? null : <WordsField {...PUBLIC_MESSAGE} value={message} onChange={setMessage} maxLength={500} disabled={control.busy} />}
          {kind === "suspend" ? (
            <div className="grid gap-1.5">
              <Label htmlFor={endsId}>{isOrg ? "First day they can work again (optional)" : "First day they're allowed back"}</Label>
              <Input id={endsId} type="date" className="w-fit" min={tomorrow} value={endsOn} disabled={control.busy} onChange={(e) => setEndsOn(e.target.value)} />
              {isOrg ? <p className="text-xs text-muted-foreground">Leave it empty to suspend them until someone lifts it.</p> : null}
            </div>
          ) : null}
          <ConfirmField name={target.name} userId={userId} value={typed} onChange={setTyped} disabled={control.busy} />
          <ControlProblem control={control} />

          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose} disabled={control.busy}>
              Cancel
            </Button>
            <Button type="submit" variant="destructive" disabled={!ready || !!control.recheck} loading={control.busy} loadingText="Saving…">
              {ACTION_LABELS[kind]}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
