import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { useState } from "react"
import { Alert, Switch, View } from "react-native"
import {
  Button,
  Card,
  Divided,
  LoadError,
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
  ADVERTISER_PERMISSIONS,
  ADVERTISER_PERMISSION_LABELS,
  type AdvertiserPermission,
  type AdvertiserRoleDto,
} from "@workspace/ops-contracts"

import { OrgNotice } from "@/components/account-gate"
import { Field } from "@/components/ui/field"
import { useTokenGetter } from "@/lib/auth/use-token-getter"
import { createOrgRole, deleteOrgRole, listOrgRoles, updateOrgRole } from "@/lib/org-client"
import { useOrgPermissions } from "@/lib/use-org"

const ROLES_KEY = ["customer-org-roles"] as const

/** The standard roles in a sentence each. An Admin runs the team, but only the owner changes roles. */
const ROLE_GUIDE = [
  ["Owner", "Can do everything, including renaming or deleting the company, changing roles and making someone else the owner. There is one owner."],
  ["Admin", "Runs the account day to day: campaigns, payments, reports and the team. You can have several."],
  ["Member", "Prepares campaigns and artwork, and reads reports. Can't send a campaign for review, spend money or manage the team."],
] as const

function RoleGuide({ onClose }: { onClose: () => void }) {
  const ui = useUi()
  return (
    <Sheet visible onClose={onClose} title="What each role can do">
      {ROLE_GUIDE.map(([name, can]) => (
        <View key={name} style={{ gap: 2 }}>
          <Text style={type.row}>{name}</Text>
          <Text style={{ ...type.body, color: ui.muted }}>{can}</Text>
        </View>
      ))}
      <Text style={{ ...type.meta, color: ui.muted }}>
        That&apos;s how Admin and Member start out. The owner can change them, so open a role to see what it allows now.
      </Text>
    </Sheet>
  )
}

function RoleSheet({
  role,
  canEdit,
  onClose,
}: {
  role: AdvertiserRoleDto | null
  canEdit: boolean
  onClose: () => void
}) {
  const ui = useUi()
  const getToken = useTokenGetter()
  const queryClient = useQueryClient()
  const [name, setName] = useState(role?.name ?? "")
  const [allowed, setAllowed] = useState<AdvertiserPermission[]>(role?.permissions ?? [])
  const before = role?.permissions ?? []
  const changed =
    name.trim() !== (role?.name ?? "") || allowed.length !== before.length || allowed.some((p) => !before.includes(p))

  async function done() {
    onClose()
    // Editing a role can change your own access too.
    await Promise.all(
      [ROLES_KEY, ["customer-org-members"], ["customer-org"]].map((queryKey) =>
        queryClient.invalidateQueries({ queryKey }),
      ),
    )
  }
  const save = useMutation({
    mutationFn: () => {
      const data = { name: name.trim(), permissions: allowed }
      return role ? updateOrgRole(getToken, role.id, data) : createOrgRole(getToken, data)
    },
    onSuccess: done,
  })
  const remove = useMutation({ mutationFn: () => deleteOrgRole(getToken, role!.id), onSuccess: done })
  const problem = save.error ?? remove.error
  const busy = save.isPending || remove.isPending

  function close() {
    if (busy) return
    if (!canEdit || !changed) return onClose()
    Alert.alert("Leave without saving?", "Your changes to this role will be lost.", [
      { text: "Keep editing", style: "cancel" },
      { text: "Leave", style: "destructive", onPress: onClose },
    ])
  }

  return (
    <Sheet
      visible
      onClose={close}
      title={role?.name ?? "New role"}
      footer={
        canEdit ? (
          <Button
            sends
            label={role ? "Save role" : "Create role"}
            disabled={!name.trim() || !changed || remove.isPending}
            loading={save.isPending}
            onPress={() => save.mutate()}
          />
        ) : undefined
      }
    >
      {problem ? <LoadError message={problem.message} /> : null}
      {canEdit ? (
        <Field
          label="Name"
          value={name}
          onChangeText={setName}
          placeholder="Media buyer"
          hint={role?.isStarter ? "Saving makes your own copy of this standard role." : undefined}
        />
      ) : (
        <Text style={{ ...type.body, color: ui.muted }}>Only the owner can change roles.</Text>
      )}
      <Card flush>
        <Divided inset={14}>
          {ADVERTISER_PERMISSIONS.map((permission) => {
            const label = ADVERTISER_PERMISSION_LABELS[permission]
            return (
              <Row
                key={permission}
                title={label}
                trailing={
                  <Switch
                    accessibilityLabel={label}
                    disabled={!canEdit || busy}
                    value={allowed.includes(permission)}
                    onValueChange={(on) =>
                      setAllowed((now) => (on ? [...now, permission] : now.filter((p) => p !== permission)))
                    }
                    trackColor={{ true: ui.good, false: ui.border }}
                    thumbColor={ui.card}
                    ios_backgroundColor={ui.border}
                  />
                }
              />
            )
          })}
        </Divided>
      </Card>
      {canEdit && role && !role.isStarter ? (
        role.memberCount > 0 ? (
          <Text style={{ ...type.meta, color: ui.muted }}>To delete this role, give its members another one first.</Text>
        ) : (
          <Button
            sends
            kind="danger"
            label="Delete role"
            disabled={save.isPending}
            loading={remove.isPending}
            onPress={() =>
              Alert.alert(`Delete ${role.name}?`, "This can't be undone.", [
                { text: "Cancel", style: "cancel" },
                { text: "Delete", style: "destructive", onPress: () => remove.mutate() },
              ])
            }
          />
        )
      ) : null}
    </Sheet>
  )
}

export default function RolesScreen() {
  const ui = useUi()
  const getToken = useTokenGetter()
  const { isOwner } = useOrgPermissions()
  const blocked = useBlockedReason() !== null
  const [guide, setGuide] = useState(false)
  const [open, setOpen] = useState<AdvertiserRoleDto | "new" | null>(null)
  const roles = useQuery({ queryKey: ROLES_KEY, queryFn: () => listOrgRoles(getToken), retry: false })

  return (
    <Screen
      refreshing={roles.isRefetching}
      onRefresh={() => void roles.refetch()}
      footer={
        isOwner ? <BlockableButton icon="plus" label="New role" onPress={() => setOpen("new")} style={{ flex: 1 }} /> : undefined
      }
    >
      <OrgNotice />
      <Text style={{ ...type.body, color: ui.muted }}>
        A role decides what someone can see and do. The owner can always do everything.
      </Text>
      <Card flush>
        <Row icon="help-circle" title="What each role can do" detail="Owner, Admin and Member" onPress={() => setGuide(true)} />
      </Card>
      {guide ? <RoleGuide onClose={() => setGuide(false)} /> : null}
      {roles.isError ? (
        <LoadError message={roles.error.message} onRetry={() => void roles.refetch()} />
      ) : (
        <TourTarget id="roles-list">
          <Card flush>
            {roles.isPending ? (
              <SkeletonRows count={3} />
            ) : (
              <Divided inset={66}>
                {roles.data.map((role) => (
                  <Row
                    key={role.id}
                    icon="shield"
                    title={role.name}
                    detail={[
                      `${role.memberCount} ${role.memberCount === 1 ? "person" : "people"}`,
                      `${role.permissions.length} of ${ADVERTISER_PERMISSIONS.length} permissions`,
                    ].join(" · ")}
                    onPress={() => setOpen(role)}
                  />
                ))}
              </Divided>
            )}
          </Card>
        </TourTarget>
      )}
      {open ? (
        <RoleSheet
          key={open === "new" ? "new" : open.id}
          role={open === "new" ? null : open}
          canEdit={isOwner && !blocked}
          onClose={() => setOpen(null)}
        />
      ) : null}
    </Screen>
  )
}
