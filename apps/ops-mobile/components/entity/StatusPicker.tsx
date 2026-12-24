import { Icon, useUi } from "@workspace/mobile-ui"
import type { FormFieldOption } from "@workspace/ops-contracts"
import * as Haptics from "expo-haptics"
import { useState } from "react"
import { ActivityIndicator, Platform, Pressable } from "react-native"

import { StatusChip, type StatusChipVariant } from "@/components/app/status-chip"
import { BottomSheetPicker } from "@/components/ui/bottom-sheet-picker"

/** The record's status, tapped to change it. */
export function StatusPicker({
  value,
  options,
  onChange,
  getVariant,
}: {
  value: string | null | undefined
  options: FormFieldOption[]
  onChange: (value: string) => Promise<unknown> | void
  /** The same colours the list rows use. */
  getVariant?: (value: string | null | undefined) => StatusChipVariant
}) {
  const ui = useUi()
  const [open, setOpen] = useState(false)
  const [saving, setSaving] = useState(false)
  const label = options.find((option) => option.value === value)?.label ?? value ?? "Set status"

  const select = async (next: string) => {
    // Closes either way: when it fails the page behind says why, and the sheet would cover it.
    setOpen(false)
    if (saving || next === value) return
    setSaving(true)
    try {
      await onChange(next)
      if (Platform.OS !== "web") void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success)
    } catch {
      // The caller shows its mutation's error.
    } finally {
      setSaving(false)
    }
  }

  return (
    <>
      <Pressable
        disabled={saving}
        onPress={() => setOpen(true)}
        hitSlop={12}
        accessibilityRole="button"
        accessibilityLabel={`Status: ${label}. Change it`}
        accessibilityState={{ busy: saving }}
        style={({ pressed }) => ({ flexDirection: "row", alignItems: "center", gap: 4, opacity: pressed ? 0.7 : 1 })}
      >
        <StatusChip label={label} variant={getVariant ? getVariant(value) : "primary"} />
        {saving ? <ActivityIndicator size="small" color={ui.muted} /> : <Icon name="chevron-down" size={16} color={ui.muted} />}
      </Pressable>
      <BottomSheetPicker visible={open} onClose={() => setOpen(false)} title="Change status" options={options} value={value ?? ""} onSelect={(next) => void select(next)} />
    </>
  )
}
