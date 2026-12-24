import { Redirect, useRouter } from "expo-router"
import { useState } from "react"

import { usePayoutFields } from "@/components/payouts/payout-fields"
import { DocumentUploadField } from "@/components/profile-setup/DocumentUploadField"
import { StepScreen } from "@/components/profile-setup/StepScreen"
import { Field } from "@/components/ui/field"
import { patchDriverProfile, useDriverProfile } from "@/lib/driver-profile"

export default function TaxPayoutStep() {
  const router = useRouter()
  const { profile, refetch, getToken } = useDriverProfile()
  const [typedPin, setTypedPin] = useState<string | null>(null)
  const { form, missing: missingPayout, fields } = usePayoutFields(profile, getToken)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)

  if (!profile) return <Redirect href="/profile-setup" />

  const kraPin = typedPin ?? profile.kra_pin ?? ""
  const certificateDoc = profile.documents.find((d) => d.type === "kra_pin_certificate")
  const missing = !kraPin.trim() ? "Add your KRA PIN to continue" : missingPayout

  async function handleNext() {
    if (!form.method) return
    setError(null)
    setSaving(true)
    try {
      await patchDriverProfile(getToken, {
        kra_pin: kraPin.trim(),
        payout_method: form.method,
        ...(form.method === "mpesa"
          ? { payout_mpesa_msisdn: form.mpesaNumber.trim() }
          : {
              payout_bank_name: form.bankName.trim(),
              payout_bank_account: form.bankAccount.trim(),
              ...(form.bankCode ? { payout_bank_code: form.bankCode } : {}),
            }),
      })
      void refetch()
      router.push("/profile-setup/review")
    } catch (err) {
      setError(err instanceof Error ? err.message : "That didn't save. Try again.")
    } finally {
      setSaving(false)
    }
  }

  return (
    <StepScreen
      stepIndex={1}
      title="Where should we pay you?"
      description="Your monthly payout goes here. Check it carefully."
      onNext={handleNext}
      missing={missing}
      nextLoading={saving}
      error={error}
    >
      {fields}
      <Field
        label="KRA PIN"
        value={kraPin}
        onChangeText={setTypedPin}
        autoCapitalize="characters"
        autoCorrect={false}
        placeholder="A012345678B"
      />
      <DocumentUploadField
        type="kra_pin_certificate"
        label="KRA PIN certificate"
        hint="Not required, but it speeds up the check"
        optional
        document={certificateDoc}
        onUploaded={() => void refetch()}
      />
    </StepScreen>
  )
}
