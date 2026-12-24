import { useState } from "react"
import { Button, Sheet, Text, type, useUi } from "@workspace/mobile-ui"

import { Field } from "@/components/ui/field"

/** For what can't be undone: the button only works once DELETE is typed, as on the web. */
export function TypeDeleteSheet({
  title,
  detail,
  label,
  onConfirm,
  onClose,
}: {
  title: string
  detail: string
  label: string
  onConfirm: () => void
  onClose: () => void
}) {
  const ui = useUi()
  const [typed, setTyped] = useState("")
  return (
    <Sheet
      visible
      onClose={onClose}
      title={title}
      footer={
        <>
          <Button kind="danger" label={label} disabled={typed.trim() !== "DELETE"} onPress={onConfirm} />
          <Button kind="text" label="Cancel" onPress={onClose} />
        </>
      }
    >
      <Text style={{ ...type.body, color: ui.muted }}>{detail}</Text>
      <Field label="Type DELETE to confirm" value={typed} onChangeText={setTyped} autoCapitalize="characters" autoCorrect={false} />
    </Sheet>
  )
}
