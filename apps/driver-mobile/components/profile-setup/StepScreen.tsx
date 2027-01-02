import { useRouter } from "expo-router"
import type { ReactNode } from "react"
import { View } from "react-native"
import { Button, LoadError, Notice, ProgressBar, Screen, StackHeader, Text, type, useUi } from "@workspace/mobile-ui"

import { useDriverProfile } from "@/lib/driver-profile"

const STEPS = 3

export function StepScreen({
  stepIndex,
  title,
  description,
  children,
  onNext,
  nextLabel = "Continue",
  /** Why the button is off, so nobody has to guess which field is missing. */
  missing,
  nextLoading,
  error,
}: {
  stepIndex: number
  title: string
  description: string
  children: ReactNode
  onNext: () => void
  nextLabel?: string
  missing?: string | null
  nextLoading?: boolean
  error?: string | null
}) {
  const ui = useUi()
  const router = useRouter()
  const { profile } = useDriverProfile()
  const reason = profile?.status === "changes_requested" || profile?.status === "rejected" ? profile.rejection_reason : null
  return (
    <Screen
      header={
        <StackHeader
          title={`Step ${stepIndex + 1} of ${STEPS}`}
          onBack={() => (router.canGoBack() ? router.back() : router.replace("/settings"))}
        />
      }
      footer={
        <View style={{ flex: 1, gap: 8 }}>
          <Button sends label={nextLabel} disabled={Boolean(missing)} loading={nextLoading} onPress={onNext} />
          {missing ? <Text style={{ ...type.meta, color: ui.muted, textAlign: "center" }}>{missing}</Text> : null}
        </View>
      }
    >
      <ProgressBar fraction={(stepIndex + 1) / STEPS} />
      <View style={{ gap: 6 }}>
        <Text style={type.heading} accessibilityRole="header">
          {title}
        </Text>
        <Text style={{ ...type.body, color: ui.muted }}>{description}</Text>
      </View>
      {reason ? <Notice tone="bad" icon="alert-circle" title="From the Admobi team" detail={reason} /> : null}
      {children}
      {error ? <LoadError message={error} /> : null}
    </Screen>
  )
}
