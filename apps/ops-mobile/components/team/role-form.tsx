import { Button, Card, Divided, Icon, Screen, Text, type as typeScale, useUi } from "@workspace/mobile-ui"
import { OPS_PERMISSIONS, type OpsPermission } from "@workspace/ops-contracts"
import { useState } from "react"
import { Pressable, View } from "react-native"

import { Field, Label } from "@/components/ui"
import { ApiErrorBanner } from "@/components/ui/api-error-banner"
import { PERMISSION_LABELS } from "@/lib/permission-labels"

/** A role's name and the sections it opens, for adding one or changing one. */
export function RoleForm({
  initial = { name: "", permissions: [] },
  saveLabel,
  saving,
  error,
  onSave,
  onDelete,
  deleteNote,
}: {
  initial?: { name: string; permissions: OpsPermission[] }
  saveLabel: string
  saving: boolean
  error: string | null
  onSave: (role: { name: string; permissions: OpsPermission[] }) => void
  /** Absent when it can't be deleted; `deleteNote` says why. */
  onDelete?: () => void
  deleteNote?: string
}) {
  const ui = useUi()
  const [name, setName] = useState(initial.name)
  const [permissions, setPermissions] = useState(initial.permissions)
  const changed = name.trim() !== initial.name || permissions.length !== initial.permissions.length || permissions.some((p) => !initial.permissions.includes(p))
  return (
    <Screen
      footer={<Button sends style={{ flex: 1 }} label={saveLabel} loading={saving} disabled={!name.trim() || !changed} onPress={() => onSave({ name: name.trim(), permissions })} />}
    >
      {error ? <ApiErrorBanner message={error} /> : null}
      <View>
        <Label>Role name</Label>
        <Field value={name} onChangeText={setName} placeholder="Support lead" autoCapitalize="sentences" editable={!saving} accessibilityLabel="Role name" />
      </View>
      <View>
        <Label>What it opens</Label>
        <Card flush>
          <Divided>
            {OPS_PERMISSIONS.map((permission) => {
              const checked = permissions.includes(permission)
              return (
                <Pressable
                  key={permission}
                  onPress={() => setPermissions((now) => (checked ? now.filter((p) => p !== permission) : [...now, permission]))}
                  disabled={saving}
                  accessibilityRole="checkbox"
                  accessibilityState={{ checked }}
                  style={({ pressed }) => ({ flexDirection: "row", alignItems: "center", gap: 12, minHeight: 48, paddingHorizontal: 14, backgroundColor: pressed ? ui.hairline : undefined })}
                >
                  <Icon name={checked ? "check-square" : "square"} size={20} color={checked ? ui.text : ui.faint} />
                  <Text style={{ ...typeScale.row, flex: 1 }}>{PERMISSION_LABELS[permission]}</Text>
                </Pressable>
              )
            })}
          </Divided>
        </Card>
      </View>
      {onDelete ? <Button kind="danger" label="Delete role" onPress={onDelete} /> : null}
      {deleteNote ? <Text style={{ ...typeScale.meta, color: ui.muted }}>{deleteNote}</Text> : null}
    </Screen>
  )
}
