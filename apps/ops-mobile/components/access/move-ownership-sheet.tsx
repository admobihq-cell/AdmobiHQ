import { Button, Chip, Sheet, Text, type as typeScale } from "@workspace/mobile-ui"
import { orgConfirmName, type OpsAdvertiserOrgDetailDto } from "@workspace/ops-contracts"
import { confirmMatches, PRIVATE_REASON } from "@workspace/ops-contracts/account-control-ui"
import { SECOND_PRESS_MS } from "@workspace/ops-contracts/campaign-change-format"
import { useState } from "react"
import { View } from "react-native"

import { ConfirmField, ControlProblem, WordsField } from "@/components/access/control-bits"
import { useControl } from "@/components/access/use-control"
import { Label } from "@/components/ui"
import { useOpsClient } from "@/lib/ops-client"

/** Makes one member the only owner. Mount it to open it. */
export function MoveOwnershipSheet({ org, onClose, onDone }: { org: OpsAdvertiserOrgDetailDto; onClose: () => void; onDone: (name: string) => void }) {
  const client = useOpsClient()
  const control = useControl()
  const [openedAt] = useState(() => Date.now())
  const [memberId, setMemberId] = useState<number | null>(null)
  const [reason, setReason] = useState("")
  const [typed, setTyped] = useState("")

  const owners = org.members.filter((m) => m.isOwner)
  // Someone who already owns it with others can be made the only one.
  const choices = org.members.filter((m) => !m.isOwner || owners.length > 1)
  const nameOf = (m: (typeof choices)[number]) => m.name ?? m.email ?? m.clerkUserId
  const chosen = choices.find((m) => m.id === memberId)
  const wanted = orgConfirmName(org)
  const ready = chosen !== undefined && reason.trim().length >= 3 && confirmMatches(typed, wanted)
  const submit = () => {
    if (!ready || !chosen || control.recheck || Date.now() - openedAt < SECOND_PRESS_MS) return
    control.run({
      send: () => client.advertiserOrgs.transferOwnership(org.id, { memberId: chosen.id, reason: reason.trim(), confirm: typed.trim() }),
      read: () => client.advertiserOrgs.get(org.id),
      seen: (page) => page.members.every((m) => m.isOwner === (m.id === chosen.id)),
      onDone: () => onDone(nameOf(chosen)),
    })
  }

  return (
    <Sheet
      visible
      onClose={() => {
        if (!control.busy) onClose()
      }}
      title="Move ownership"
      footer={
        <>
          {choices.length ? <Button sends label="Move ownership" loading={control.busy} disabled={!ready || !!control.recheck} onPress={submit} /> : null}
          <Button kind="text" label={choices.length ? "Cancel" : "Close"} disabled={control.busy} onPress={onClose} />
        </>
      }
    >
      <Text style={typeScale.body}>
        {`The new owner gets full control${owners.length ? `, and ${owners.map(nameOf).join(", ")} stays as a member` : ""}. We tell both of them that Admobi did it. They don’t see your reason.`}
      </Text>
      {choices.length === 0 ? (
        <Text style={typeScale.body}>There is nobody else in this organization. Someone has to join it before ownership can move.</Text>
      ) : (
        <>
          <View>
            <Label>New owner</Label>
            <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
              {choices.map((m) => (
                <Chip key={m.id} label={m.name && m.email ? `${m.name} (${m.email})` : nameOf(m)} selected={m.id === memberId} disabled={control.busy} onPress={() => setMemberId(m.id)} />
              ))}
            </View>
          </View>
          <WordsField {...PRIVATE_REASON} value={reason} onChange={setReason} maxLength={1000} disabled={control.busy} />
          <ConfirmField name={wanted} value={typed} onChange={setTyped} disabled={control.busy} />
        </>
      )}
      <ControlProblem control={control} />
    </Sheet>
  )
}
