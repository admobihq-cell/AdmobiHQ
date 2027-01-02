import { useMutation, useQueryClient } from "@tanstack/react-query"
import { Button, Notice, Sheet, Text, type as typeScale, useUi } from "@workspace/mobile-ui"
import { createInFlightGuard, PAUSE_COPY, PAUSE_REMINDERS, pauseUpdateSchema, type PauseDto, type PauseUpdateInput } from "@workspace/ops-contracts"
import { useMemo, useState } from "react"
import { View } from "react-native"

import { PickerField } from "@/components/finances/picker-field"
import { Field, Label } from "@/components/ui"
import { formatSendError } from "@/lib/format-error"
import { API_URL, useOpsClient } from "@/lib/ops-client"
import { pausesKey } from "@/lib/use-pauses"

/** Asks before pausing or resuming one part of Admobi. Mounted only while open, so it starts fresh each time. */
export function PauseSheet({ pause, onClose }: { pause: PauseDto; onClose: () => void }) {
  const ui = useUi()
  const client = useOpsClient()
  const queryClient = useQueryClient()
  const guard = useMemo(() => createInFlightGuard(), [])
  const copy = PAUSE_COPY[pause.key]
  const name = copy.label.toLowerCase()
  const [reason, setReason] = useState("")
  const [message, setMessage] = useState(copy.message)
  const [remind, setRemind] = useState("4")
  const [error, setError] = useState<string | null>(null)

  const save = useMutation({
    mutationFn: (body: PauseUpdateInput) => client.pauses.update(body),
    onSuccess: (next) => {
      queryClient.setQueryData<{ items: PauseDto[] }>(pausesKey, (old) => old && { items: old.items.map((p) => (p.key === next.key ? next : p)) })
      onClose()
    },
    onError: (e) => setError(formatSendError(e, API_URL)),
    // Also after an error: a lost answer may still have changed it, and the list behind must say so.
    onSettled: () => {
      guard.finish()
      void queryClient.invalidateQueries({ queryKey: pausesKey })
    },
  })

  function submit() {
    if (!guard.tryStart()) return
    const parsed = pauseUpdateSchema.safeParse(
      pause.paused ? { key: pause.key, paused: false } : { key: pause.key, paused: true, reason, message, remindInHours: remind === "none" ? null : Number(remind) },
    )
    if (!parsed.success) {
      guard.finish()
      return setError(parsed.error.issues[0]?.message ?? "Check what you wrote and try again.")
    }
    setError(null)
    save.mutate(parsed.data)
  }

  const busy = save.isPending
  return (
    <Sheet
      visible
      onClose={() => {
        if (!busy) onClose()
      }}
      title={pause.paused ? `Resume ${name}?` : `Pause ${name}?`}
      footer={
        <>
          {error ? (
            <View accessibilityLiveRegion="assertive">
              <Notice title={error} />
            </View>
          ) : null}
          <Button sends kind={pause.paused ? "primary" : "danger"} label={pause.paused ? `Resume ${name}` : `Pause ${name}`} loading={busy} onPress={submit} />
          <Button kind="text" label="Cancel" disabled={busy} onPress={onClose} />
        </>
      }
    >
      <Text style={{ ...typeScale.body, color: ui.muted }}>
        {pause.paused ? "This starts working again for everyone straight away." : `${copy.stops} ${copy.keepsGoing}`}
      </Text>
      {pause.paused ? null : (
        <>
          <View>
            <Label>Why? Only the team sees this</Label>
            <Field value={reason} onChangeText={setReason} multiline style={{ minHeight: 72 }} maxLength={300} editable={!busy} autoCapitalize="sentences" accessibilityLabel="Why? Only the team sees this" />
          </View>
          <View>
            <Label>What people see when they try</Label>
            <Field value={message} onChangeText={setMessage} multiline maxLength={300} editable={!busy} autoCapitalize="sentences" accessibilityLabel="What people see when they try" />
          </View>
          <PickerField label="Remind us it's paused" placeholder="Choose when" options={PAUSE_REMINDERS} value={remind} onSelect={setRemind} disabled={busy} />
          <Text style={{ ...typeScale.meta, color: ui.muted }}>The notice on Overview turns red then. Nothing resumes by itself.</Text>
        </>
      )}
    </Sheet>
  )
}
