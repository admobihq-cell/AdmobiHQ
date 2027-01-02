import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { useRouter } from "expo-router"
import { useState } from "react"
import { Alert, View } from "react-native"
import {
  Button,
  Card,
  CardHeader,
  Chip,
  Divided,
  LoadError,
  Notice,
  Row,
  Screen,
  Sheet,
  SkeletonRows,
  Text,
  TourTarget,
  type,
  useUi,
  BlockableButton,
  useBlockedReason,
} from "@workspace/mobile-ui"
import {
  orgCan,
  type AdvertiserAdminRequestDto,
  type AdvertiserInvitationDto,
  type AdvertiserMemberDto,
  type AdvertiserOrgDto,
  type AdvertiserRoleDto,
} from "@workspace/ops-contracts"

import { OrgNotice } from "@/components/account-gate"
import { ADMIN_REQUESTS_KEY, AdminRequestsSection } from "@/components/settings/admin-requests-section"
import { UserAvatar } from "@/components/settings/user-avatar"
import { Field } from "@/components/ui/field"
import { useCustomerSession } from "@/lib/auth/use-customer-session"
import { useTokenGetter } from "@/lib/auth/use-token-getter"
import {
  inviteOrgMember,
  listAdminRequests,
  listOrgMembers,
  listOrgRoles,
  removeOrgMember,
  renameOrg,
  revokeOrgInvitation,
  transferOrgOwnership,
  updateOrgMember,
} from "@/lib/org-client"
import { ORG_QUERY_KEY, useOrg } from "@/lib/use-org"

const MEMBERS_KEY = ["customer-org-members"] as const
const ROLES_KEY = ["customer-org-roles"] as const

const memberName = (m: AdvertiserMemberDto) => m.name ?? m.email ?? "Teammate"
const dayMonth = (iso: string) => new Date(iso).toLocaleDateString("en-KE", { day: "numeric", month: "short" })

/** Runs a team change and refreshes what it touches; your own access can change too. */
function useTeamChange<T>(run: (input: T) => Promise<unknown>, onDone?: () => void) {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: run,
    onSuccess: async () => {
      onDone?.()
      await Promise.all(
        [MEMBERS_KEY, ORG_QUERY_KEY, ROLES_KEY].map((queryKey) => queryClient.invalidateQueries({ queryKey })),
      )
    },
  })
}

function RoleChips({
  roles,
  value,
  onChange,
}: {
  roles: AdvertiserRoleDto[]
  value: number | null
  onChange: (id: number) => void
}) {
  return (
    <View style={{ gap: 8 }}>
      <Text style={type.label}>Role</Text>
      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
        {roles.map((role) => (
          <Chip key={role.id} label={role.name} check selected={role.id === value} onPress={() => onChange(role.id)} />
        ))}
      </View>
    </View>
  )
}

function InviteSheet({ visible, onClose, roles }: { visible: boolean; onClose: () => void; roles: AdvertiserRoleDto[] }) {
  const getToken = useTokenGetter()
  const [email, setEmail] = useState("")
  const [picked, setPicked] = useState<number | null>(null)
  const roleId = picked ?? roles.find((r) => r.name === "Member")?.id ?? roles[0]?.id ?? null
  const invite = useTeamChange(
    () => inviteOrgMember(getToken, { email: email.trim(), roleId: roleId! }),
    () => {
      setEmail("")
      setPicked(null)
      onClose()
    },
  )
  return (
    <Sheet
      visible={visible}
      onClose={onClose}
      title="Invite someone"
      footer={
        <Button
          sends
          label="Send invitation"
          disabled={!email.includes("@") || roleId == null}
          loading={invite.isPending}
          onPress={() => invite.mutate(undefined)}
        />
      }
    >
      <Field
        label="Email"
        value={email}
        onChangeText={setEmail}
        placeholder="colleague@company.co.ke"
        keyboardType="email-address"
        autoCapitalize="none"
        autoCorrect={false}
        problem={invite.error?.message}
        hint="They get a link to join."
      />
      <RoleChips roles={roles} value={roleId} onChange={setPicked} />
    </Sheet>
  )
}

function MemberSheet({
  member,
  onClose,
  roles,
  isOwner,
  request,
}: {
  member: AdvertiserMemberDto
  onClose: () => void
  roles: AdvertiserRoleDto[]
  isOwner: boolean
  request?: AdvertiserAdminRequestDto
}) {
  const ui = useUi()
  const getToken = useTokenGetter()
  const [roleId, setRoleId] = useState<number | null>(member.roleId)
  const changeRole = useTeamChange(() => updateOrgMember(getToken, member.id, { roleId: roleId!, isOwner: false }), onClose)
  const makeOwner = useTeamChange(() => transferOrgOwnership(getToken, member.id), onClose)
  const remove = useTeamChange(() => removeOrgMember(getToken, member.id), onClose)
  const busy = changeRole.isPending || makeOwner.isPending || remove.isPending
  const problem = changeRole.error ?? makeOwner.error ?? remove.error
  const blocked = useBlockedReason() !== null
  const name = memberName(member)

  return (
    <Sheet
      visible
      onClose={onClose}
      title={name}
      footer={
        <BlockableButton
          sends
          label="Save role"
          disabled={busy || roleId == null || roleId === member.roleId}
          loading={changeRole.isPending}
          onPress={() => changeRole.mutate(undefined)}
        />
      }
    >
      {member.name && member.email ? <Text style={{ ...type.body, color: ui.muted }}>{member.email}</Text> : null}
      <RoleChips roles={roles} value={roleId} onChange={setRoleId} />
      {request ? (
        <Notice
          icon="message-circle"
          title={`Asked to be an admin · ${request.status === "approved" ? "Approved" : request.status === "withdrawn" ? "Withdrawn" : "Declined"}`}
          detail={[request.reason, request.reviewNote].filter(Boolean).join("\n")}
        />
      ) : null}
      {problem ? <LoadError message={problem.message} /> : null}
      <Card flush>
        <Divided inset={66}>
          {isOwner ? (
            <Row
              icon="award"
              title="Make owner"
              onPress={
                busy || blocked
                  ? undefined
                  : () =>
                      Alert.alert(
                        `Make ${name} the owner?`,
                        "You'll become a regular member and lose owner access. Only they can give it back.",
                        [
                          { text: "Cancel", style: "cancel" },
                          { text: "Make owner", style: "destructive", onPress: () => makeOwner.mutate(undefined) },
                        ],
                      )
              }
            />
          ) : null}
          <Row
            icon="user-minus"
            title="Remove from team"
            onPress={
              busy
                ? undefined
                : () =>
                    Alert.alert(`Remove ${name}?`, "They lose access right away. You can invite them again later.", [
                      { text: "Cancel", style: "cancel" },
                      { text: "Remove", style: "destructive", onPress: () => remove.mutate(undefined) },
                    ])
            }
          />
        </Divided>
      </Card>
    </Sheet>
  )
}

function InvitationSheet({ invite, onClose }: { invite: AdvertiserInvitationDto; onClose: () => void }) {
  const ui = useUi()
  const getToken = useTokenGetter()
  const declined = invite.status === "declined"
  // Inviting the same address again renews the link and sends a new email.
  const resend = useTeamChange(() => inviteOrgMember(getToken, { email: invite.email, roleId: invite.roleId! }), onClose)
  const revoke = useTeamChange(() => revokeOrgInvitation(getToken, invite.id), onClose)
  const problem = resend.error ?? revoke.error
  return (
    <Sheet visible onClose={onClose} title={invite.email}>
      <Text style={{ ...type.body, color: ui.muted }}>
        {invite.roleName ?? "Member"} ·{" "}
        {declined ? "They turned this down" : `The link works until ${dayMonth(invite.expiresAt)}`}
      </Text>
      {problem ? <LoadError message={problem.message} /> : null}
      <BlockableButton
        sends
        label={declined ? "Ask again" : "Send it again"}
        disabled={invite.roleId == null || revoke.isPending}
        loading={resend.isPending}
        onPress={() => resend.mutate(undefined)}
      />
      {declined ? null : (
        <Button
          sends
          kind="danger"
          label="Cancel invitation"
          disabled={resend.isPending}
          loading={revoke.isPending}
          onPress={() => revoke.mutate(undefined)}
        />
      )}
    </Sheet>
  )
}

function RenameSheet({ visible, onClose, org }: { visible: boolean; onClose: () => void; org: AdvertiserOrgDto }) {
  const getToken = useTokenGetter()
  const [name, setName] = useState(org.name ?? "")
  const rename = useTeamChange(() => renameOrg(getToken, { name: name.trim() }), onClose)
  return (
    <Sheet
      visible={visible}
      onClose={onClose}
      title="Company name"
      footer={
        <BlockableButton
          sends
          label="Save"
          disabled={!name.trim() || name.trim() === org.name}
          loading={rename.isPending}
          onPress={() => rename.mutate(undefined)}
        />
      }
    >
      <Field
        label="Company name"
        value={name}
        onChangeText={setName}
        hint="Shown on campaigns and invitations."
        problem={rename.error?.message}
      />
    </Sheet>
  )
}

function Team({ org }: { org: AdvertiserOrgDto }) {
  const router = useRouter()
  const getToken = useTokenGetter()
  const session = useCustomerSession()
  const userId = session.status === "authenticated" ? session.userId : null
  const [open, setOpen] = useState<"invite" | "rename" | null>(null)
  const [member, setMember] = useState<AdvertiserMemberDto | null>(null)
  const [invitation, setInvitation] = useState<AdvertiserInvitationDto | null>(null)

  const members = useQuery({ queryKey: MEMBERS_KEY, queryFn: () => listOrgMembers(getToken), retry: false })
  const roles = useQuery({ queryKey: ROLES_KEY, queryFn: () => listOrgRoles(getToken), retry: false })
  const requests = useQuery({ queryKey: ADMIN_REQUESTS_KEY, queryFn: () => listAdminRequests(getToken), retry: false })
  // The API refuses a role with more access than your own, so it isn't offered.
  const grantable = (roles.data ?? []).filter((r) => r.permissions.every((p) => orgCan(org, p)))
  const people = members.data?.members ?? []
  const invitations = members.data?.invitations ?? []
  const lastRequest = (m: AdvertiserMemberDto) =>
    (requests.data ?? [])
      .filter((r) => r.clerkUserId === m.clerkUserId && r.status !== "pending")
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))[0]

  return (
    <Screen
      refreshing={members.isRefetching}
      onRefresh={() => {
        void members.refetch()
        void roles.refetch()
        void requests.refetch()
      }}
      footer={
        <>
          <TourTarget id="team-invite" style={{ flex: 1 }}>
            <BlockableButton icon="plus" label="Invite someone" disabled={!grantable.length} onPress={() => setOpen("invite")} />
          </TourTarget>
          <Button kind="secondary" label="Roles" onPress={() => router.push("/settings/team/roles")} />
        </>
      }
    >
      <OrgNotice />
      <AdminRequestsSection canReview />

      {/* Without the roles nobody can be invited or moved, so say why the button is off. */}
      {roles.isError ? <LoadError message={roles.error.message} onRetry={() => void roles.refetch()} /> : null}
      {members.isError ? (
        <LoadError message={members.error.message} onRetry={() => void members.refetch()} />
      ) : (
        <TourTarget id="team-members">
          <Card flush>
            <CardHeader title="Members" detail={members.data ? String(people.length) : undefined} />
            {members.isPending ? (
              <SkeletonRows count={3} lead="person" />
            ) : (
              <Divided inset={66}>
                {people.map((m) => {
                  const you = m.clerkUserId === userId
                  const name = memberName(m)
                  const editable = !m.isOwner && !you
                  return (
                    <Row
                      key={m.id}
                      tile={<UserAvatar name={name} solid={you} />}
                      title={you ? `${name} · You` : name}
                      detail={m.isOwner ? "Owner" : (m.roleName ?? "Member")}
                      onPress={editable ? () => setMember(m) : undefined}
                      accessibilityLabel={editable ? `${name}, ${m.roleName ?? "Member"}. Change role or remove` : undefined}
                    />
                  )
                })}
              </Divided>
            )}
          </Card>
        </TourTarget>
      )}

      {invitations.length ? (
        <Card flush>
          <CardHeader title="Invitations" detail={String(invitations.length)} />
          <Divided inset={66}>
            {invitations.map((i) => (
              <Row
                key={i.id}
                icon="mail"
                title={i.email}
                detail={`${i.roleName ?? "Member"} · ${i.status === "declined" ? "turned down" : `sent ${dayMonth(i.createdAt)}`}`}
                onPress={() => setInvitation(i)}
              />
            ))}
          </Divided>
        </Card>
      ) : null}

      {orgCan(org, "org:manage") ? (
        <Card flush>
          <Row icon="briefcase" title="Company name" detail={org.name ?? "Not set"} onPress={() => setOpen("rename")} />
        </Card>
      ) : null}

      <InviteSheet visible={open === "invite"} onClose={() => setOpen(null)} roles={grantable} />
      {open === "rename" ? <RenameSheet visible onClose={() => setOpen(null)} org={org} /> : null}
      {member ? (
        <MemberSheet
          key={member.id}
          member={member}
          onClose={() => setMember(null)}
          roles={(roles.data ?? []).filter((r) => r.id === member.roleId || grantable.includes(r))}
          isOwner={org.isOwner}
          request={lastRequest(member)}
        />
      ) : null}
      {invitation ? <InvitationSheet key={invitation.id} invite={invitation} onClose={() => setInvitation(null)} /> : null}
    </Screen>
  )
}

export default function TeamSettingsScreen() {
  const query = useOrg()
  const org = query.data
  if (org && orgCan(org, "team:manage")) return <Team org={org} />
  return (
    <Screen>
      {org ? (
        <>
          <Card flush>
            <Row
              icon="users"
              title={org.name ?? "Your company"}
              detail={`${org.memberCount} ${org.memberCount === 1 ? "person" : "people"} · Your role: ${org.myRoleName ?? "Member"}`}
            />
          </Card>
          <AdminRequestsSection canReview={false} />
        </>
      ) : query.isError ? (
        <LoadError message={query.error.message} onRetry={() => void query.refetch()} />
      ) : (
        <Card flush>
          <SkeletonRows count={3} lead="person" />
        </Card>
      )}
    </Screen>
  )
}
