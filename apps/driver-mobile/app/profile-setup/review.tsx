import { Redirect, useRouter } from "expo-router"
import { useState } from "react"
import { Text, type, useUi } from "@workspace/mobile-ui"

import { StepScreen } from "@/components/profile-setup/StepScreen"
import { SubmittedDetails } from "@/components/settings/submitted-details"
import { submitDriverProfile, useDriverProfile } from "@/lib/driver-profile"

export default function ReviewStep() {
  const ui = useUi()
  const router = useRouter()
  const { profile, refetch, getToken } = useDriverProfile()
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState<string | null>(null)

  if (!profile) return <Redirect href="/profile-setup" />

  async function handleSubmit() {
    setError(null)
    setSubmitting(true)
    try {
      await submitDriverProfile(getToken)
      await refetch()
      // Out of the steps first, so going back from the status doesn't reopen a form that's been sent.
      router.dismissAll()
      router.push("/settings/account")
    } catch (err) {
      setError(err instanceof Error ? err.message : "That didn't send. Try again.")
      setSubmitting(false)
    }
  }

  return (
    <StepScreen
      stepIndex={2}
      title="Check and send"
      description="Make sure everything is right before it goes to the Admobi team."
      onNext={handleSubmit}
      nextLabel="Send for checking"
      nextLoading={submitting}
      error={error}
    >
      <SubmittedDetails profile={profile} full />
      <Text style={{ ...type.meta, color: ui.muted }}>
        By sending this, you confirm it&apos;s accurate. The{" "}
        <Text accessibilityRole="link" style={{ ...type.meta, fontWeight: "600" }} onPress={() => router.push("/legal/terms")}>
          terms
        </Text>{" "}
        explain what happens if a document turns out to be false.
      </Text>
    </StepScreen>
  )
}
