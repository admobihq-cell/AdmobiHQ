"use client"

import { useState } from "react"
import type { DriverProfileDto } from "@workspace/ops-contracts"

import { Input } from "@workspace/ui/components/input"
import { Label } from "@workspace/ui/components/label"
import { patchDriverProfile } from "@/lib/driver-profile-client"
import { usePayoutFields } from "@/components/payouts/payout-fields"
import { DocumentUploadField } from "@/components/profile-setup/document-upload-field"
import { StepShell } from "@/components/profile-setup/steps/step-shell"
import type { GetToken } from "@/lib/driver-profile-client"

export function TaxPayoutStep({
  profile,
  getToken,
  onProfileChange,
  onStepComplete,
  onBack,
}: {
  profile: DriverProfileDto
  getToken: GetToken
  onProfileChange: (profile: DriverProfileDto) => void
  onStepComplete: (profile: DriverProfileDto) => void
  onBack: () => void
}) {
  const [kraPin, setKraPin] = useState(profile.kra_pin ?? "")
  const { form, complete, fields } = usePayoutFields(profile, getToken)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const certificateDoc = profile.documents.find((d) => d.type === "kra_pin_certificate")

  const canContinue = kraPin.trim() && complete

  async function handleNext() {
    if (!form.method) return
    setError(null)
    setSaving(true)
    try {
      const updated = await patchDriverProfile(getToken, {
        kra_pin: kraPin.trim(),
        payout_method: form.method,
        ...(form.method === "mpesa"
          ? { payout_mpesa_msisdn: form.mpesaMsisdn.trim() }
          : {
              payout_bank_name: form.bankName.trim(),
              payout_bank_account: form.bankAccount.trim(),
              ...(form.bankCode ? { payout_bank_code: form.bankCode } : {}),
            }),
      })
      onStepComplete(updated)
    } catch (err) {
      setError(err instanceof Error ? err.message : "Couldn't save — try again")
    } finally {
      setSaving(false)
    }
  }

  return (
    <StepShell
      title="Tax & payout"
      description="Needed for tax compliance and to know where to send your earnings."
      onBack={onBack}
      onNext={handleNext}
      nextDisabled={!canContinue}
      nextLoading={saving}
      error={error}
    >
      <div className="space-y-1.5">
        <Label htmlFor="kra_pin">KRA PIN</Label>
        <Input
          id="kra_pin"
          value={kraPin}
          onChange={(e) => setKraPin(e.target.value)}
          placeholder="A012345678B"
        />
      </div>

      <DocumentUploadField
        type="kra_pin_certificate"
        label="KRA PIN certificate (optional)"
        hint="A photo of your KRA PIN certificate speeds up review, but isn't required."
        document={certificateDoc}
        onUploaded={(doc) => {
          onProfileChange({
            ...profile,
            documents: [
              ...profile.documents.filter((d) => d.type !== "kra_pin_certificate"),
              doc,
            ],
          })
        }}
      />

      {fields}
    </StepShell>
  )
}
