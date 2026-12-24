import { useEffect, useState, type ReactNode } from "react"
import { View } from "react-native"
import { Card, Chip, Divided, Row, Text, type } from "@workspace/mobile-ui"
import type { DriverPayoutMethod, DriverProfileDto } from "@workspace/ops-contracts"

import { Field } from "@/components/ui/field"
import { fetchPayoutBanks } from "@/lib/driver-profile"

const METHODS: { key: DriverPayoutMethod; label: string }[] = [
  { key: "mpesa", label: "M-Pesa" },
  { key: "bank", label: "Bank account" },
]

export type PayoutForm = {
  method: DriverPayoutMethod | null
  mpesaNumber: string
  bankName: string
  /** Empty when the bank was typed and not picked from the list. */
  bankCode: string
  bankAccount: string
}

/** Where to send the money: the fields, what they hold, and what is still missing. Starts from the saved profile. */
export function usePayoutFields(
  profile: DriverProfileDto | null,
  getToken: () => Promise<string | null>,
): { form: PayoutForm; missing: string | null; fields: ReactNode } {
  // Only what was changed: the saved details show underneath, however late they load.
  const [edits, setEdits] = useState<Partial<PayoutForm>>({})
  const [banks, setBanks] = useState<{ name: string; code: string }[] | null>(null)
  const form: PayoutForm = {
    method: (profile?.payout_method as DriverPayoutMethod | null | undefined) ?? null,
    mpesaNumber: profile?.payout_mpesa_msisdn ?? "",
    bankName: profile?.payout_bank_name ?? "",
    bankCode: profile?.payout_bank_code ?? "",
    bankAccount: profile?.payout_bank_account ?? "",
    ...edits,
  }
  const { method, mpesaNumber, bankName, bankCode, bankAccount } = form
  const change = (next: Partial<PayoutForm>) => setEdits((now) => ({ ...now, ...next }))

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

  const missing = !method
    ? "Choose how you want to be paid"
    : method === "mpesa"
      ? mpesaNumber.trim()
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

  const fields = (
    <>
      <View style={{ gap: 8 }}>
        <Text style={type.label}>Payout method</Text>
        <View style={{ flexDirection: "row", gap: 8 }}>
          {METHODS.map((m) => (
            <Chip key={m.key} check label={m.label} selected={method === m.key} onPress={() => change({ method: m.key })} />
          ))}
        </View>
      </View>
      {method === "mpesa" ? (
        <Field
          label="M-Pesa number"
          hint="The number registered to M-Pesa in your own name"
          value={mpesaNumber}
          onChangeText={(text) => change({ mpesaNumber: text })}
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
            onChangeText={(text) => change({ bankName: text, bankCode: "" })}
            autoCorrect={false}
            placeholder="Start typing your bank"
          />
          {matches.length ? (
            <Card flush>
              <Divided inset={14}>
                {matches.map((b) => (
                  <Row key={b.code} title={b.name} onPress={() => change({ bankName: b.name, bankCode: b.code })} />
                ))}
              </Divided>
            </Card>
          ) : null}
          <Field
            label="Account number"
            value={bankAccount}
            onChangeText={(text) => change({ bankAccount: text })}
            keyboardType="number-pad"
          />
        </>
      ) : null}
    </>
  )
  return { form, missing, fields }
}
