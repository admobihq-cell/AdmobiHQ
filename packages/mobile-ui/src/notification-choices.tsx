import { useEffect, useState, useSyncExternalStore } from "react"
import { Switch, View } from "react-native"
import type { NotificationAudience, NotificationPreferenceInput, NotificationPreferencesDto, PlatformFlagKey } from "@workspace/ops-contracts"
import { ALWAYS_ON_NOTE, CHOICES_INTRO, choiceRows, createNotificationChoices, type ChoiceRow } from "@workspace/ops-contracts/notification-choices"

import { Button } from "./controls"
import { SkeletonRows } from "./skeleton"
import { Card, CardHeader, Divided, LoadError, Notice } from "./surfaces"
import { Text } from "./text"
import { useUi } from "./theme"
import { type } from "./tokens"

const CHANNELS = [
  { channel: "push", label: "Phone alert" },
  { channel: "email", label: "Email" },
] as const

/**
 * A person's own choices: each optional message, by phone and by email. A switch moves at once, and goes back with a
 * message when it couldn't be saved. `request` reads the choices, or saves one change and answers with all of them.
 */
export function NotificationChoices({
  audience,
  isOn,
  request,
}: {
  audience: NotificationAudience
  /** Whether a platform flag is on. What isn't sent yet has no switch. */
  isOn: (flag: PlatformFlagKey) => boolean
  request: (change?: NotificationPreferenceInput) => Promise<NotificationPreferencesDto>
}) {
  const ui = useUi()
  const [store] = useState(() => createNotificationChoices(request))
  const { status, preferences, problem, unsure, checking } = useSyncExternalStore(store.subscribe, store.get, store.get)
  useEffect(() => void store.load(), [store])

  const intro = <Text style={{ ...type.body, color: ui.muted }}>{CHOICES_INTRO[audience]}</Text>
  if (status === "error") {
    return (
      <>
        {intro}
        <LoadError message="We couldn't load your choices." onRetry={() => void store.load()} />
      </>
    )
  }
  return (
    <>
      {intro}
      <View accessibilityLiveRegion="assertive" style={{ gap: 8 }}>
        {problem ? <Notice tone="bad" title="That wasn't saved" detail={problem} /> : null}
        {unsure ? (
          <>
            <Notice tone="review" title={unsure} />
            <Button kind="secondary" size="medium" label="Check again" loading={checking} onPress={() => void store.checkAgain()} />
          </>
        ) : null}
      </View>
      <Card flush>
        <CardHeader title="What we send you" />
        {status === "loading" ? (
          <SkeletonRows count={4} lead="none" />
        ) : (
          <Divided>
            {choiceRows(preferences, isOn).map((row) => (
              <Choice key={row.type} row={row} onChange={(channel, enabled) => store.set({ type: row.type, channel, enabled })} />
            ))}
          </Divided>
        )}
      </Card>
      <Text style={{ ...type.meta, color: ui.muted }}>{ALWAYS_ON_NOTE[audience]}</Text>
    </>
  )
}

function Choice({ row, onChange }: { row: ChoiceRow; onChange: (channel: "push" | "email", enabled: boolean) => void }) {
  const ui = useUi()
  return (
    <View style={{ paddingHorizontal: 14, paddingVertical: 12, gap: 4 }}>
      <Text style={type.row}>{row.label}</Text>
      <Text style={{ ...type.meta, color: ui.muted }}>{row.about}</Text>
      {CHANNELS.map(({ channel, label }) => {
        const value = row[channel]
        return value === null ? null : (
          <View key={channel} style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", minHeight: 44 }}>
            <Text style={type.body}>{label}</Text>
            <Switch
              value={value}
              onValueChange={(on) => onChange(channel, on)}
              accessibilityLabel={`${row.label}, ${label.toLowerCase()}`}
              trackColor={{ true: ui.good, false: ui.border }}
              thumbColor={ui.card}
              ios_backgroundColor={ui.border}
            />
          </View>
        )
      })}
    </View>
  )
}
