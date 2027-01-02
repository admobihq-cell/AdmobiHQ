import { Button, Chip, Sheet, Text, type as typeScale, useUi } from "@workspace/mobile-ui"
import { formatDate, type AdvertiserInvitationDto, type OpsAdvertiserOrgDetailDto, type RemovedMemberDto } from "@workspace/ops-contracts"
import { useState } from "react"
import { View } from "react-native"

import { ControlProblem } from "@/components/access/control-bits"
import { useControl } from "@/components/access/use-control"
import { ListRow } from "@/components/app/list-row"
import { Label } from "@/components/ui"
import { useOpsClient } from "@/lib/ops-client"

const UNSURE = "We lost the connection. There is a new link, but we don't know if the email went out. If they don't have it in a few minutes, send it again."

/** One pending invitation. `canResend` is for admins. */
export function InvitationRow({ orgId, invitation, canResend, refresh }: { orgId: number; invitation: AdvertiserInvitationDto; canResend: boolean; refresh: () => Promise<unknown> }) {
  const client = useOpsClient()
  const control = useControl()
  const [done, setDone] = useState<string | null>(null)
  return (
    <View>
      <ListRow title={invitation.email} subtitle={`Invited, until ${formatDate(invitation.expiresAt)}`} initials={invitation.email} statusLabel={invitation.roleName ?? "Member"} />
      {canResend ? (
        <View style={{ gap: 8, paddingHorizontal: 14, paddingBottom: 12 }}>
          {done ? (
            <Text style={typeScale.meta} accessibilityLiveRegion="polite">
              {done}
            </Text>
          ) : null}
          <ControlProblem control={control} />
          <Button
            sends
            kind="secondary"
            size="medium"
            label="Send again"
            accessibilityLabel={`Send the invitation to ${invitation.email} again`}
            loading={control.busy}
            disabled={!!control.recheck}
            onPress={() => {
              setDone(null)
              control.run({
                send: () => client.advertiserOrgs.resendInvitation(orgId, invitation.id),
                read: () => client.advertiserOrgs.get(orgId),
                seen: (page) => page.invitations.some((i) => i.id === invitation.id && i.expiresAt !== invitation.expiresAt),
                onDone: (answer) => {
                  setDone(answer ? "Sent again. The link they had before no longer works." : UNSURE)
                  return refresh()
                },
              })
            }}
          />
        </View>
      ) : null}
    </View>
  )
}

/** Someone who was removed and can be put back, with a role to choose. Never as an owner. */
export function RemovedMemberRow({
  orgId,
  member,
  roles,
  onRestored,
}: {
  orgId: number
  member: RemovedMemberDto
  roles: NonNullable<OpsAdvertiserOrgDetailDto["roles"]>
  onRestored: (name: string) => Promise<unknown>
}) {
  const ui = useUi()
  const client = useOpsClient()
  const control = useControl()
  const [open, setOpen] = useState(false)
  const [roleId, setRoleId] = useState(() => roles.find((r) => r.id === member.roleId)?.id ?? null)
  const label = member.name ?? member.email ?? "Former member"
  const close = () => {
    if (control.busy) return
    setOpen(false)
    control.reset()
  }
  return (
    <>
      <ListRow title={label} subtitle={member.name ? (member.email ?? undefined) : undefined} meta={`Removed ${formatDate(member.removedAt)}`} initials={label} onPress={() => setOpen(true)} />
      <Sheet
        visible={open}
        onClose={close}
        title={`Put ${label} back?`}
        footer={
          <>
            <Button
              sends
              label="Put back"
              loading={control.busy}
              disabled={roleId === null || !!control.recheck}
              onPress={() => {
                if (roleId === null || control.recheck) return
                control.run({
                  send: () => client.advertiserOrgs.restoreMember(orgId, member.id, { roleId }),
                  read: () => client.advertiserOrgs.get(orgId),
                  seen: (page) => page.members.some((m) => m.id === member.id),
                  onDone: () => {
                    setOpen(false)
                    return onRestored(label)
                  },
                })
              }}
            />
            <Button kind="text" label="Cancel" disabled={control.busy} onPress={close} />
          </>
        }
      >
        <Text style={{ ...typeScale.body, color: ui.muted }}>They get the role you choose, and we tell them they&rsquo;re back. They never come back as an owner.</Text>
        <View>
          <Label>Role</Label>
          <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
            {roles.map((role) => (
              <Chip key={role.id} label={role.name} selected={role.id === roleId} disabled={control.busy} onPress={() => setRoleId(role.id)} />
            ))}
          </View>
        </View>
        <ControlProblem control={control} />
      </Sheet>
    </>
  )
}
