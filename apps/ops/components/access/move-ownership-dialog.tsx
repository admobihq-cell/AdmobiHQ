"use client"

import { useId, useState } from "react"
import { orgConfirmName, type OpsAdvertiserOrgDetailDto } from "@workspace/ops-contracts"
import { confirmMatches, PRIVATE_REASON } from "@workspace/ops-contracts/account-control-ui"

import { Button } from "@workspace/ui/components/button"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@workspace/ui/components/dialog"
import { Label } from "@workspace/ui/components/label"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@workspace/ui/components/select"
import { useConfirmStep } from "@workspace/ui/hooks/use-confirm-step"
import { ConfirmField, ControlProblem, WordsField } from "@/components/access/control-bits"
import { useControl } from "@/components/access/use-control"
import { useOpsClient } from "@/lib/ops-client"

/** Makes one member the only owner. Mount it to open it. */
export function MoveOwnershipDialog({ org, onClose, onDone }: { org: OpsAdvertiserOrgDetailDto; onClose: () => void; onDone: (name: string) => void }) {
  const client = useOpsClient()
  const control = useControl()
  const step = useConfirmStep()
  const selectId = useId()
  const [memberId, setMemberId] = useState("")
  const [reason, setReason] = useState("")
  const [typed, setTyped] = useState("")

  const owners = org.members.filter((m) => m.isOwner)
  // Someone who already owns it with others can be made the only one.
  const choices = org.members.filter((m) => !m.isOwner || owners.length > 1)
  const nameOf = (m: (typeof choices)[number]) => m.name ?? m.email ?? m.clerkUserId
  const chosen = choices.find((m) => String(m.id) === memberId)
  const wanted = orgConfirmName(org)
  const ready = chosen !== undefined && reason.trim().length >= 3 && confirmMatches(typed, wanted)

  return (
    <Dialog open onOpenChange={(open) => !open && !control.busy && onClose()}>
      <DialogContent className="max-h-[calc(100dvh-2rem)] overflow-y-auto sm:max-w-md" showCloseButton={!control.busy} {...step.contentProps}>
        <form
          className="grid gap-4"
          onSubmit={(event) => {
            event.preventDefault()
            if (!ready || !chosen || control.recheck || step.tooSoon()) return
            control.run({
              send: () => client.advertiserOrgs.transferOwnership(org.id, { memberId: chosen.id, reason: reason.trim(), confirm: typed.trim() }),
              read: () => client.advertiserOrgs.get(org.id),
              seen: (page) => page.members.every((m) => m.isOwner === (m.id === chosen.id)),
              onDone: () => onDone(nameOf(chosen)),
            })
          }}
        >
          <DialogHeader>
            <DialogTitle>Move ownership</DialogTitle>
            <DialogDescription>
              The new owner gets full control{owners.length ? `, and ${owners.map(nameOf).join(", ")} stays as a member` : ""}. We tell both of them that Admobi did it. They don&apos;t see your reason.
            </DialogDescription>
          </DialogHeader>
          {choices.length === 0 ? (
            <p className="rounded-lg border bg-muted/50 px-3 py-2.5 text-sm">There is nobody else in this organization. Someone has to join it before ownership can move.</p>
          ) : (
            <>
              <div className="grid gap-1.5">
                <Label htmlFor={selectId}>New owner</Label>
                <Select value={memberId} onValueChange={setMemberId} disabled={control.busy}>
                  <SelectTrigger id={selectId} className="w-full">
                    <SelectValue placeholder="Choose a member" />
                  </SelectTrigger>
                  <SelectContent>
                    {choices.map((m) => (
                      <SelectItem key={m.id} value={String(m.id)}>
                        {nameOf(m)}
                        {m.name && m.email ? ` (${m.email})` : ""}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <WordsField {...PRIVATE_REASON} value={reason} onChange={setReason} maxLength={1000} disabled={control.busy} />
              <ConfirmField name={wanted} value={typed} onChange={setTyped} disabled={control.busy} />
            </>
          )}
          <ControlProblem control={control} />
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose} disabled={control.busy}>
              {choices.length === 0 ? "Close" : "Cancel"}
            </Button>
            {choices.length === 0 ? null : (
              <Button type="submit" disabled={!ready || !!control.recheck} loading={control.busy} loadingText="Moving…">
                Move ownership
              </Button>
            )}
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
