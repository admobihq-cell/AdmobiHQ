import { Button, Chip, Notice, Sheet, Text, type as typeScale, useUi } from "@workspace/mobile-ui"
import type { OpsRoleDto, TeamRoleUpdateInput } from "@workspace/ops-contracts"
import { useEffect, useState } from "react"
import { View } from "react-native"

import { Field, Label } from "@/components/ui"
import { ADMIN_VALUE, decodeTier, memberValue, tierOptions } from "@/lib/team-tier"

export function InviteSheet({
  visible,
  onClose,
  roles,
  initialEmail = "",
  submitting,
  error,
  onSubmit,
}: {
  visible: boolean
  onClose: () => void
  roles: OpsRoleDto[]
  initialEmail?: string
  submitting: boolean
  error?: string | null
  onSubmit: (input: { email: string } & TeamRoleUpdateInput) => void
}) {
  const ui = useUi()
  const [email, setEmail] = useState(initialEmail)
  const [tier, setTier] = useState(ADMIN_VALUE)
  const firstRole = roles[0]?.id

  useEffect(() => {
    if (!visible) return
    setEmail(initialEmail)
    setTier(firstRole === undefined ? ADMIN_VALUE : memberValue(firstRole))
  }, [visible, initialEmail, firstRole])

  const access = decodeTier(tier)
  const role = roles.find((r) => memberValue(r.id) === tier)
  const close = () => {
    if (!submitting) onClose()
  }
  return (
    <Sheet
      visible={visible}
      onClose={close}
      title="Invite someone"
      footer={
        <>
          <Button sends label="Send invitation" loading={submitting} disabled={!email.trim() || !access} onPress={() => access && onSubmit({ email: email.trim(), ...access })} />
          <Button kind="text" label="Cancel" disabled={submitting} onPress={close} />
        </>
      }
    >
      <View>
        <Label>Email</Label>
        <Field value={email} onChangeText={setEmail} placeholder="name@admobihq.com" keyboardType="email-address" autoCorrect={false} editable={!submitting} accessibilityLabel="Email" />
      </View>
      <View>
        <Label>Role</Label>
        <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
          {tierOptions(roles).map((option) => (
            <Chip key={option.value} check label={option.label} selected={tier === option.value} onPress={() => setTier(option.value)} />
          ))}
        </View>
        <Text style={{ ...typeScale.meta, color: ui.muted, marginTop: 8 }}>
          {role ? `Opens ${role.permissions.length} ${role.permissions.length === 1 ? "section" : "sections"}.` : "Admins can open everything, including Team and Money."}
        </Text>
      </View>
      {error ? <Notice title={error} /> : null}
    </Sheet>
  )
}
