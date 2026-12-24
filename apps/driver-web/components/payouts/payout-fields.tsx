"use client"

import { useEffect, useState, type ReactNode } from "react"
import type { DriverPayoutMethod, DriverProfileDto } from "@workspace/ops-contracts"

import { Input } from "@workspace/ui/components/input"
import { Label } from "@workspace/ui/components/label"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@workspace/ui/components/select"

import { fetchPayoutBanks, type GetToken } from "@/lib/driver-profile-client"

export type PayoutForm = {
  method: DriverPayoutMethod | ""
  mpesaMsisdn: string
  bankName: string
  /** Empty when the bank was typed because the list couldn't load. */
  bankCode: string
  bankAccount: string
}

/** Where to send the money: the fields and what they hold. Shared by the application step and the change form. */
export function usePayoutFields(
  profile: DriverProfileDto,
  getToken: GetToken,
): { form: PayoutForm; complete: boolean; fields: ReactNode } {
  const [form, setForm] = useState<PayoutForm>({
    method: (profile.payout_method as DriverPayoutMethod | null) ?? "",
    mpesaMsisdn: profile.payout_mpesa_msisdn ?? "",
    bankName: profile.payout_bank_name ?? "",
    bankCode: profile.payout_bank_code ?? "",
    bankAccount: profile.payout_bank_account ?? "",
  })
  const { method, mpesaMsisdn, bankName, bankCode, bankAccount } = form
  const change = (next: Partial<PayoutForm>) => setForm((now) => ({ ...now, ...next }))
  // Null while loading or if Paystack's list is unavailable: then the typed name is kept.
  const [banks, setBanks] = useState<{ name: string; code: string }[] | null>(null)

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

  const complete =
    method === "mpesa"
      ? mpesaMsisdn.trim().length > 0
      : method === "bank"
        ? bankName.trim().length > 0 && bankAccount.trim().length > 0
        : false

  const fields = (
    <>
      <div className="space-y-1.5">
        <Label htmlFor="payout_method">Payout method</Label>
        <Select value={method} onValueChange={(v) => change({ method: v as DriverPayoutMethod })}>
          <SelectTrigger id="payout_method" className="w-full">
            <SelectValue placeholder="Choose a payout method" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="mpesa">M-Pesa</SelectItem>
            <SelectItem value="bank">Bank transfer</SelectItem>
          </SelectContent>
        </Select>
      </div>

      {method === "mpesa" ? (
        <div className="space-y-1.5">
          <Label htmlFor="mpesa_msisdn">M-Pesa number</Label>
          <Input
            id="mpesa_msisdn"
            value={mpesaMsisdn}
            onChange={(e) => change({ mpesaMsisdn: e.target.value })}
            placeholder="07XXXXXXXX"
          />
        </div>
      ) : null}

      {method === "bank" ? (
        <div className="grid gap-4 sm:grid-cols-2">
          <div className="space-y-1.5">
            <Label htmlFor="bank_name">Bank</Label>
            {banks ? (
              <Select
                value={bankCode}
                onValueChange={(code) => change({ bankCode: code, bankName: banks.find((b) => b.code === code)?.name ?? "" })}
              >
                <SelectTrigger id="bank_name" className="w-full">
                  <SelectValue placeholder={bankName || "Choose your bank"} />
                </SelectTrigger>
                <SelectContent>
                  {banks.map((b) => (
                    <SelectItem key={b.code} value={b.code}>
                      {b.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            ) : (
              <Input id="bank_name" value={bankName} onChange={(e) => change({ bankName: e.target.value, bankCode: "" })} />
            )}
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="bank_account">Account number</Label>
            <Input
              id="bank_account"
              value={bankAccount}
              onChange={(e) => change({ bankAccount: e.target.value })}
            />
          </div>
        </div>
      ) : null}
    </>
  )
  return { form, complete, fields }
}
