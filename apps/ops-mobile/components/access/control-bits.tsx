import { Button, Notice, Text, type as typeScale, useUi } from "@workspace/mobile-ui"
import { confirmMatches } from "@workspace/ops-contracts/account-control-ui"
import { View } from "react-native"

import type { Control } from "@/components/access/use-control"
import { Field, Label } from "@/components/ui"

/** What went wrong, with "Check again" while nobody knows if it went through. */
export function ControlProblem({ control }: { control: Control }) {
  if (!control.problem) return null
  return (
    <View style={{ gap: 8 }} accessibilityRole="alert" accessibilityLiveRegion="assertive">
      <Notice tone="review" title={control.problem} />
      {control.recheck ? <Button kind="secondary" size="medium" label="Check again" onPress={control.recheck} /> : null}
    </View>
  )
}

/** A text box that says underneath who reads it. */
export function WordsField({ label, hint, value, onChange, maxLength, disabled = false }: { label: string; hint?: string; value: string; onChange: (value: string) => void; maxLength: number; disabled?: boolean }) {
  const ui = useUi()
  return (
    <View>
      <Label>{label}</Label>
      <Field value={value} onChangeText={onChange} multiline maxLength={maxLength} editable={!disabled} autoCapitalize="sentences" accessibilityLabel={label} accessibilityHint={hint} />
      {hint ? <Text style={{ ...typeScale.meta, color: ui.muted, marginTop: 4 }}>{hint}</Text> : null}
    </View>
  )
}

/** Type the name to confirm. `userId` is accepted too while Clerk is down. */
export function ConfirmField({ name, userId, value, onChange, disabled = false }: { name: string | null; userId?: string | null; value: string; onChange: (value: string) => void; disabled?: boolean }) {
  const ui = useUi()
  const wanted = name ?? userId ?? ""
  const wrong = value.trim() !== "" && !confirmMatches(value, wanted, userId) && value.trim().length >= wanted.length
  return (
    <View>
      <Label>{`Type “${wanted}” to confirm`}</Label>
      <Field value={value} onChangeText={onChange} maxLength={200} autoCorrect={false} autoComplete="off" editable={!disabled} error={wrong} accessibilityLabel={`Type ${wanted} to confirm`} />
      {wrong ? <Text style={{ ...typeScale.meta, color: ui.bad, marginTop: 4 }}>That isn&rsquo;t the same. Check the spelling.</Text> : null}
    </View>
  )
}
