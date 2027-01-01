"use client"

import { useState } from "react"
import { useQueryClient } from "@tanstack/react-query"
import type { AdvertiserInvitationDto, OpsAdvertiserOrgDetailDto, RemovedMemberDto } from "@workspace/ops-contracts"

import { Badge } from "@workspace/ui/components/badge"
import { Button } from "@workspace/ui/components/button"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@workspace/ui/components/select"
import { ControlProblem } from "@/components/access/control-bits"
import { orgKey } from "@/components/access/target"
import { useControl } from "@/components/access/use-control"
import { formatDate } from "@/lib/format"
import { useOpsClient } from "@/lib/ops-client"

const TWICE = "We lost the connection. There is a new link, but we don't know if the email went out. If they don't have it in a few minutes, send it again."

/** One pending invitation. `canResend` is for admins. */
export function InvitationRow({ orgId, invitation, canResend }: { orgId: number; invitation: AdvertiserInvitationDto; canResend: boolean }) {
  const client = useOpsClient()
  const queryClient = useQueryClient()
  const control = useControl()
  const [done, setDone] = useState<string | null>(null)
  return (
    <li className="space-y-2 px-4 py-3">
      <div className="flex flex-wrap items-center gap-3">
        <div className="min-w-0 flex-1 basis-40">
          <p className="truncate text-sm font-medium">{invitation.email}</p>
          <p className="text-xs text-muted-foreground">Expires {formatDate(invitation.expiresAt)}</p>
        </div>
        <Badge variant="outline" className="shrink-0">
          {invitation.roleName ?? "Member"}
        </Badge>
        {canResend ? (
          <Button
            size="sm"
            variant="outline"
            aria-label={`Send the invitation to ${invitation.email} again`}
            disabled={!!control.recheck}
            loading={control.busy}
            loadingText="Sending…"
            onClick={() => {
              setDone(null)
              control.run({
                send: () => client.advertiserOrgs.resendInvitation(orgId, invitation.id),
                read: () => client.advertiserOrgs.get(orgId),
                seen: (page) => page.invitations.some((i) => i.id === invitation.id && i.expiresAt !== invitation.expiresAt),
                onDone: (answer) => {
                  setDone(answer ? "Sent again. The link they had before no longer works." : TWICE)
                  return queryClient.invalidateQueries({ queryKey: orgKey(orgId) })
                },
              })
            }}
          >
            Send again
          </Button>
        ) : null}
      </div>
      {done ? (
        <p role="status" className="text-xs">
          {done}
        </p>
      ) : null}
      <ControlProblem control={control} />
    </li>
  )
}

/** Someone who was removed and can be put back, with a role to choose. Never as an owner. */
export function RemovedMemberRow({ orgId, member, roles, onRestored }: { orgId: number; member: RemovedMemberDto; roles: NonNullable<OpsAdvertiserOrgDetailDto["roles"]>; onRestored: (name: string) => void }) {
  const client = useOpsClient()
  const queryClient = useQueryClient()
  const control = useControl()
  const [roleId, setRoleId] = useState(() => (roles.some((r) => r.id === member.roleId) ? String(member.roleId) : ""))
  const label = member.name ?? member.email ?? "Former member"
  return (
    <li className="space-y-2 px-4 py-3">
      <div className="flex flex-wrap items-center gap-3">
        <div className="min-w-0 flex-1 basis-40">
          <p className="truncate text-sm font-medium">{label}</p>
          <p className="truncate text-xs text-muted-foreground">
            {member.name && member.email ? `${member.email}, removed ` : "Removed "}
            {formatDate(member.removedAt)}
          </p>
        </div>
        <Select value={roleId} onValueChange={setRoleId} disabled={control.busy}>
          <SelectTrigger size="sm" aria-label={`Role for ${label}`} className="w-36">
            <SelectValue placeholder="Choose a role" />
          </SelectTrigger>
          <SelectContent>
            {roles.map((role) => (
              <SelectItem key={role.id} value={String(role.id)}>
                {role.name}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Button
          size="sm"
          variant="outline"
          aria-label={`Put ${label} back`}
          disabled={roleId === "" || !!control.recheck}
          loading={control.busy}
          loadingText="Saving…"
          onClick={() =>
            control.run({
              send: () => client.advertiserOrgs.restoreMember(orgId, member.id, { roleId: Number(roleId) }),
              read: () => client.advertiserOrgs.get(orgId),
              seen: (page) => page.members.some((m) => m.id === member.id),
              onDone: () => {
                onRestored(label)
                return queryClient.invalidateQueries({ queryKey: orgKey(orgId) })
              },
            })
          }
        >
          Put back
        </Button>
      </div>
      <ControlProblem control={control} />
    </li>
  )
}
