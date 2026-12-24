import { useRouter } from "expo-router"
import { Button, Card, Text, type, useUi } from "@workspace/mobile-ui"

/** Details are locked once Admobi has checked them, so changes go through the team. */
export function AskToChange({ detail, category, subject }: { detail: string; category: "billing" | "driver"; subject: string }) {
  const ui = useUi()
  const router = useRouter()
  return (
    <Card>
      <Text style={type.card}>Something changed?</Text>
      <Text style={{ ...type.body, color: ui.muted }}>{detail}</Text>
      <Button
        kind="secondary"
        size="medium"
        label="Ask us to change this"
        onPress={() => router.push({ pathname: "/settings/support/new", params: { category, subject } })}
      />
    </Card>
  )
}
