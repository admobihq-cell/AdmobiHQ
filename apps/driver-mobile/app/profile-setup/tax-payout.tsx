import { Redirect, useRouter } from "expo-router"
import { useEffect, useState } from "react"
import { View } from "react-native"
import { Card, Chip, Divided, Row, Text, type } from "@workspace/mobile-ui"
import type { DriverPayoutMethod } from "@workspace/ops-contracts"

import { DocumentUploadField } from "@/components/profile-setup/DocumentUploadField"
import { StepScreen } from "@/components/profile-setup/StepScreen"
import { Field } from "@/components/ui/field"
import { fetchPayoutBanks, patchDriverProfile, useDriverProfile } from "@/lib/driver-profile"

const METHODS: { key: DriverPayoutMethod; label: string }[] = [
  { key: "mpesa", label: "M-Pesa" },
  { key: "bank", label: "Bank account" },
]

export default function TaxPayoutStep() {
  const router = useRouter()
  const { profile, refetch, getToken } = useDriverProfile()
  const [kraPin, setKraPin] = useState("")
  const [method, setMethod] = useState<DriverPayoutMethod | null>(null)
  const [mpesaMsisdn, setMpesaMsisdn] = useState("")
  const [bankName, setBankName] = useState("")
  const [bankAccount, setBankAccount] = useState("")
  const [bankCode, setBankCode] = useState("")
  const [banks, setBanks] = useState<{ name: string; code: string }[] | null>(null)
  const [hydrated, setHydrated] = useState(false)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    if (method !== "bank" || banks) return
    let live = true
    fetchPayoutBanks(getToken)
      .then((list) => live && setBanks(list))
      .catch(() => undefined)
    return () => {
      live = false
    }
  }, [method, banks, getToken])

  useEffect(() => {
    if (hydrated || !profile) return
    setKraPin(profile.kra_pin ?? "")
    setMethod((profile.payout_method as DriverPayoutMethod | null) ?? null)
    setMpesaMsisdn(profile.payout_mpesa_msisdn ?? "")
    setBankName(profile.payout_bank_name ?? "")
    setBankAccount(profile.payout_bank_account ?? "")
    setBankCode(profile.payout_bank_code ?? "")
    setHydrated(true)
  }, [hydrated, profile])

  if (!profile) return <Redirect href="/profile-setup" />

  const certificateDoc = profile.documents.find((d) => d.type === "kra_pin_certificate")
  const missing = !kraPin.trim()
    ? "Add your KRA PIN to continue"
    : !method
      ? "Choose how you want to be paid"
      : method === "mpesa"
        ? mpesaMsisdn.trim()
          ? null
          : "Add your M-Pesa number to continue"
        : !bankName.trim()
          ? "Add your bank to continue"
          : !bankAccount.trim()
            ? "Add your account number to continue"
            : null
  const matches =
    banks && !bankCode && bankName.trim().length >= 2
      ? banks.filter((b) => b.name.toLowerCase().includes(bankName.trim().toLowerCase())).slice(0, 6)
      : []

  async function handleNext() {
    if (!method) return
    setError(null)
    setSaving(true)
    try {
      await patchDriverProfile(getToken, {
        kra_pin: kraPin.trim(),
        payout_method: method,
        ...(method === "mpesa"
          ? { payout_mpesa_msisdn: mpesaMsisdn.trim() }
          : {
              payout_bank_name: bankName.trim(),
              payout_bank_account: bankAccount.trim(),
              ...(bankCode ? { payout_bank_code: bankCode } : {}),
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
      description="Your monthly payout goes here. Check it carefully: once you're approved, only the Admobi team can change it."
      onNext={handleNext}
      missing={missing}
      nextLoading={saving}
      error={error}
    >
      <View style={{ gap: 8 }}>
        <Text style={type.label}>Payout method</Text>
        <View style={{ flexDirection: "row", gap: 8 }}>
          {METHODS.map((m) => (
            <Chip key={m.key} check label={m.label} selected={method === m.key} onPress={() => setMethod(m.key)} />
          ))}
        </View>
      </View>
      {method === "mpesa" ? (
        <Field
          label="M-Pesa number"
          hint="The number registered to M-Pesa in your own name"
          value={mpesaMsisdn}
          onChangeText={setMpesaMsisdn}
          keyboardType="phone-pad"
          placeholder="07XX XXX XXX"
        />
      ) : null}
      {method === "bank" ? (
        <>
          <Field
            label="Bank"
            hint={banks && !bankCode ? "Pick your bank from the list, so payouts reach it" : undefined}
            value={bankName}
            onChangeText={(text) => {
              setBankName(text)
              setBankCode("")
            }}
            autoCorrect={false}
            placeholder="Start typing your bank"
          />
          {matches.length ? (
            <Card flush>
              <Divided inset={14}>
                {matches.map((b) => (
                  <Row
                    key={b.code}
                    title={b.name}
                    onPress={() => {
                      setBankName(b.name)
                      setBankCode(b.code)
                    }}
                  />
                ))}
              </Divided>
            </Card>
          ) : null}
          <Field label="Account number" value={bankAccount} onChangeText={setBankAccount} keyboardType="number-pad" />
        </>
      ) : null}
      <Field
        label="KRA PIN"
        value={kraPin}
        onChangeText={setKraPin}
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
