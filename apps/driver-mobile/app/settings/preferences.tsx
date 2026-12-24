import { Linking, Switch, View } from "react-native"
import { Card, CardHeader, Chip, Row, Screen, Text, TourTarget, type, useUi } from "@workspace/mobile-ui"

import type { ThemeOption } from "@/lib/theme/palettes"
import { useTheme } from "@/lib/theme/provider"

const THEMES: { key: ThemeOption; label: string }[] = [
  { key: "system", label: "Same as phone" },
  { key: "light", label: "Light" },
  { key: "dark", label: "Dark" },
]

export default function PreferencesScreen() {
  const ui = useUi()
  const { theme, setTheme } = useTheme()
  return (
    <Screen>
      <Card>
        <Text style={type.card}>Appearance</Text>
        <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
          {THEMES.map((t) => (
            <Chip key={t.key} check label={t.label} selected={theme === t.key} onPress={() => setTheme(t.key)} />
          ))}
        </View>
      </Card>
      <Card flush>
        <CardHeader title="Notifications" />
        <Row
          icon="bell"
          title="Alerts on this phone"
          detail="Payouts, safety replies and news. Turn them on or off in your phone's settings."
          onPress={() => void Linking.openSettings()}
        />
      </Card>
      <Card>
        <Text style={type.card}>Deliveries</Text>
        <TourTarget id="preferences-deliveries" style={{ flexDirection: "row", alignItems: "center", gap: 12 }}>
          <View style={{ flex: 1, gap: 2 }}>
            <Text style={type.row}>Carry deliveries alongside your screen</Text>
            <Text style={{ ...type.meta, color: ui.muted }}>Not available yet. You&apos;ll be able to turn this on once delivery jobs start.</Text>
          </View>
          <Switch value={false} disabled accessibilityLabel="Carry deliveries alongside your screen, not available yet" />
        </TourTarget>
      </Card>
    </Screen>
  )
}
