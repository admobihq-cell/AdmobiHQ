import { Redirect, useRouter } from "expo-router"
import { useEffect, useState } from "react"

import { DocumentUploadField } from "@/components/profile-setup/DocumentUploadField"
import { StepScreen } from "@/components/profile-setup/StepScreen"
import { Field } from "@/components/ui/field"
import { patchDriverProfile, useDriverProfile } from "@/lib/driver-profile"

export default function ProfileStep() {
  const router = useRouter()
  const { profile, refetch, getToken } = useDriverProfile()
  const [fullName, setFullName] = useState("")
  const [phone, setPhone] = useState("")
  const [city, setCity] = useState("")
  const [nationalId, setNationalId] = useState("")
  const [hydrated, setHydrated] = useState(false)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    if (hydrated || !profile) return
    setFullName(profile.full_name ?? "")
    setPhone(profile.phone ?? "")
    setCity(profile.city ?? "")
    setNationalId(profile.national_id_number ?? "")
    setHydrated(true)
  }, [hydrated, profile])

  if (!profile) return <Redirect href="/profile-setup" />

  const nationalIdDoc = profile.documents.find((d) => d.type === "national_id")
  const photoDoc = profile.documents.find((d) => d.type === "profile_photo")
  const missing = !fullName.trim()
    ? "Add your full name to continue"
    : !phone.trim()
      ? "Add your phone number to continue"
      : !city.trim()
        ? "Add your city to continue"
        : !nationalId.trim()
          ? "Add your National ID number to continue"
          : !nationalIdDoc
            ? "Add a photo of your National ID to continue"
            : !photoDoc
              ? "Add your profile photo to continue"
              : null

  async function handleNext() {
    setError(null)
    setSaving(true)
    try {
      await patchDriverProfile(getToken, {
        full_name: fullName.trim(),
        phone: phone.trim(),
        city: city.trim(),
        national_id_number: nationalId.trim(),
      })
      void refetch()
      router.push("/profile-setup/tax-payout")
    } catch (err) {
      setError(err instanceof Error ? err.message : "That didn't save. Try again.")
    } finally {
      setSaving(false)
    }
  }

  return (
    <StepScreen
      stepIndex={0}
      title="About you"
      description="Clear photos in good light work best. Only the Admobi team sees them, to confirm who you are."
      onNext={handleNext}
      missing={missing}
      nextLoading={saving}
      error={error}
    >
      <Field
        label="Full name"
        hint="As it appears on your National ID"
        value={fullName}
        onChangeText={setFullName}
        autoComplete="name"
        autoCapitalize="words"
      />
      <Field label="Phone number" value={phone} onChangeText={setPhone} keyboardType="phone-pad" autoComplete="tel" placeholder="07XX XXX XXX" />
      <Field label="City" value={city} onChangeText={setCity} autoCapitalize="words" placeholder="Nairobi" />
      <Field label="National ID number" value={nationalId} onChangeText={setNationalId} keyboardType="number-pad" />
      <DocumentUploadField
        type="national_id"
        label="National ID (front)"
        hint="Lay it flat, with all four corners in the photo"
        document={nationalIdDoc}
        onUploaded={() => void refetch()}
      />
      <DocumentUploadField
        type="profile_photo"
        label="Profile photo"
        hint="Your face, looking at the camera"
        document={photoDoc}
        onUploaded={() => void refetch()}
      />
    </StepScreen>
  )
}
