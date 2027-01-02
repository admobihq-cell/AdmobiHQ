import { useAuth } from "@clerk/clerk-expo"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { Button, Card, Divided, EmptyState, IconButton, LoadError, Row, Screen, TourTarget } from "@workspace/mobile-ui"
import { formatDate, formatDateTime, type TeamInvitationDto, type TeamMemberDto, type TeamRoleUpdateInput } from "@workspace/ops-contracts"
import { useState } from "react"
import { Alert, View } from "react-native"

import { ListExportButton } from "@/components/app/export-button"
import { FilterMenus } from "@/components/app/filter-menus"
import { ListRow } from "@/components/app/list-row"
import { PickedBar, SelectableRow } from "@/components/app/record-list"
import { SectionLabel } from "@/components/app/section-label"
import { SkeletonListRows } from "@/components/app/skeleton"
import { InviteSheet } from "@/components/team/invite-sheet"
import { TeamTabs } from "@/components/team/team-tabs"
import { BottomSheetPicker } from "@/components/ui/bottom-sheet-picker"
import { ConfirmDialog } from "@/components/ui/confirm-dialog"
import { SearchBox } from "@/components/ui/search-box"
import { formatOpsError } from "@/lib/format-error"
import { API_URL, useOpsClient } from "@/lib/ops-client"
import { usePageHeader } from "@/lib/page-header"
import { useSelection } from "@/lib/use-selection"
import { ADMIN_VALUE, decodeTier, memberValue, tierOptions } from "@/lib/team-tier"

const TIERS = [
  { key: "admin", label: "Admins" },
  { key: "member", label: "Members" },
]

/** Who can open this app and the web console, and what they can do there. */
export default function TeamMembersScreen() {
  usePageHeader("Team")
  const client = useOpsClient()
  const queryClient = useQueryClient()
  const { userId: me } = useAuth()
  const [text, setText] = useState("")
  const [tier, setTier] = useState<string | null>(null)
  const [inviting, setInviting] = useState<string | null>(null)
  const [changing, setChanging] = useState<TeamMemberDto | null>(null)
  const [removing, setRemoving] = useState<TeamMemberDto | null>(null)

  const teamQuery = useQuery({ queryKey: ["team"], queryFn: () => client.team.list() })
  const rolesQuery = useQuery({ queryKey: ["roles"], queryFn: () => client.roles.list() })
  const team = teamQuery.data
  const members = (team?.members ?? [])
    .filter((m) => (!tier || m.role === tier) && m.email.toLowerCase().includes(text.trim().toLowerCase()))
    .map((m) => ({ ...m, id: m.userId }))
  const selection = useSelection<string>(`${tier}:${text}`)
  const roles = rolesQuery.data?.items ?? []
  const error = teamQuery.error ?? rolesQuery.error
  const refetch = () => {
    void teamQuery.refetch()
    void rolesQuery.refetch()
  }

  const done = () => {
    void queryClient.invalidateQueries({ queryKey: ["team"] })
    setInviting(null)
    setChanging(null)
    setRemoving(null)
  }
  const failed = (title: string) => (err: unknown) => Alert.alert(title, formatOpsError(err, API_URL))
  // The invite form keeps its own error, so what was typed isn't lost behind an alert.
  const invite = useMutation({ mutationFn: (input: { email: string } & TeamRoleUpdateInput) => client.team.invite(input), onSuccess: done })
  const setRole = useMutation({
    mutationFn: ({ member, input }: { member: TeamMemberDto; input: TeamRoleUpdateInput }) => client.team.updateRole(member.userId, input),
    onSuccess: done,
    onError: failed("Couldn't change the role"),
  })
  const remove = useMutation({
    mutationFn: (member: TeamMemberDto) => client.team.removeMember(member.userId),
    onSuccess: done,
    onError: failed("Couldn't remove them"),
  })
  const revoke = useMutation({
    mutationFn: (invitation: TeamInvitationDto) => client.team.revokeInvitation(invitation.id),
    onSuccess: done,
    onError: failed("Couldn't cancel the invitation"),
  })
  const openInvite = (email: string) => {
    invite.reset()
    setInviting(email)
  }

  const exportButton = (
    <ListExportButton
      entity="admin"
      title="Team"
      rows={members}
      selectedIds={selection.ids}
      columns={[
        { header: "Email", value: (m) => m.email },
        { header: "Role", value: (m) => m.roleName ?? (m.role === "admin" ? "Admin" : "Member") },
        { header: "Joined", value: (m) => formatDateTime(m.joinedAt) },
      ]}
    />
  )

  return (
    <>
      <Screen refreshing={teamQuery.isRefetching} onRefresh={refetch}>
        <TourTarget id="team-tools" style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
          <View style={{ flex: 1 }}>
            <TeamTabs active="members" />
          </View>
          {selection.active ? null : exportButton}
          <IconButton icon="user-plus" label="Invite someone" tone="ink" size={44} onPress={() => openInvite("")} />
        </TourTarget>

        {error && !team ? (
          <LoadError message={formatOpsError(error, API_URL)} onRetry={refetch} />
        ) : !team ? (
          <Card flush>
            <SkeletonListRows count={5} lines={2} end="chevron" />
          </Card>
        ) : (
          <>
            {rolesQuery.error ? <LoadError message={formatOpsError(rolesQuery.error, API_URL)} onRetry={refetch} /> : null}
            <SearchBox value={text} onChange={setText} placeholder="Search email" />
            <FilterMenus menus={[{ label: "Access", options: TIERS.map(({ key, label }) => ({ value: key, label })), value: tier, onChange: setTier }]} />
            {selection.active ? (
              <PickedBar count={selection.ids.size} onClear={selection.clear}>
                {exportButton}
              </PickedBar>
            ) : null}
            <Card flush>
              {members.length === 0 ? (
                <EmptyState icon="users" title={team.members.length ? "No one matches" : "No members yet"} />
              ) : (
                <Divided inset={62}>
                  {members.map((member) => {
                    const admin = member.role === "admin"
                    return (
                      <SelectableRow key={member.userId} id={member.userId} selection={selection}>
                        <ListRow
                          title={member.email}
                          subtitle={[admin ? "Admin" : (member.roleName ?? "No role yet"), member.userId === me ? "you" : `joined ${formatDate(member.joinedAt)}`].join(" · ")}
                          initials={member.email}
                          // Admins are locked here, as on the web console.
                          onPress={selection.active ? () => selection.toggle(member.userId) : admin ? undefined : () => setChanging(member)}
                          onLongPress={() => selection.toggle(member.userId)}
                        />
                      </SelectableRow>
                    )
                  })}
                </Divided>
              )}
            </Card>

            {team.invitations.length > 0 ? (
              <>
                <SectionLabel title="Invited" />
                <Card flush>
                  <Divided>
                    {team.invitations.map((invitation) => (
                      <Row
                        key={invitation.id}
                        title={invitation.email}
                        detail={`${invitation.role === "admin" ? "Admin" : "Member"} · sent ${formatDate(invitation.createdAt)}`}
                        trailing={
                          <Button
                            sends
                            size="medium"
                            kind="secondary"
                            label="Cancel"
                            accessibilityHint={`Cancels the invitation to ${invitation.email}`}
                            loading={revoke.isPending && revoke.variables?.id === invitation.id}
                            onPress={() => revoke.mutate(invitation)}
                          />
                        }
                      />
                    ))}
                  </Divided>
                </Card>
              </>
            ) : null}

            {team.notYetInvited.length > 0 ? (
              <>
                <SectionLabel title="Not on the team" detail="Have an Admobi account" />
                <Card flush>
                  <Divided>
                    {team.notYetInvited.map((person) => (
                      <Row
                        key={person.userId}
                        title={person.email}
                        trailing={<Button size="medium" kind="secondary" label="Add" accessibilityHint={`Invites ${person.email}`} onPress={() => openInvite(person.email)} />}
                      />
                    ))}
                  </Divided>
                </Card>
              </>
            ) : null}
          </>
        )}
      </Screen>

      <InviteSheet
        visible={inviting !== null}
        onClose={() => setInviting(null)}
        roles={roles}
        initialEmail={inviting ?? ""}
        submitting={invite.isPending}
        error={invite.error ? formatOpsError(invite.error, API_URL) : null}
        onSubmit={(input) => invite.mutate(input)}
      />
      <BottomSheetPicker
        visible={changing !== null}
        onClose={() => setChanging(null)}
        title={changing?.email ?? "Change role"}
        options={tierOptions(roles)}
        value={!changing ? "" : changing.role === "admin" ? ADMIN_VALUE : changing.roleId ? memberValue(changing.roleId) : ""}
        onSelect={(value) => {
          const input = decodeTier(value)
          if (changing && input && !setRole.isPending) setRole.mutate({ member: changing, input })
        }}
        footer={
          <Button
            kind="danger"
            label="Remove from the team"
            onPress={() => {
              setRemoving(changing)
              setChanging(null)
            }}
          />
        }
      />
      <ConfirmDialog
        sends
        visible={removing !== null}
        title="Remove from the team?"
        message={`${removing?.email ?? "They"} will lose access to Admobi Ops straight away. You can invite them again later.`}
        confirmLabel={remove.isPending ? "Removing…" : "Remove"}
        destructive
        onConfirm={() => removing && !remove.isPending && remove.mutate(removing)}
        onCancel={() => setRemoving(null)}
      />
    </>
  )
}
