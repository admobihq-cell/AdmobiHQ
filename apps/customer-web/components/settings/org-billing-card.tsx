"use client"

import { useEffect, useState } from "react"
import { useAuth } from "@clerk/nextjs"
import { useMutation, useQueryClient } from "@tanstack/react-query"
import { toast } from "sonner"

import { type AdvertiserOrgDto, orgCan } from "@workspace/ops-contracts"
import { BlockableButton } from "@workspace/ui/components/account-restriction"
import { Input } from "@workspace/ui/components/input"
import { Label } from "@workspace/ui/components/label"

import { SettingsCard } from "@/components/settings/settings-card"
import { updateOrg } from "@/lib/org-client"

/**
 * Invoice recipient and KRA PIN. These belong to the company, not whoever is
 * admin today — Kenyan tax invoices are issued against a company PIN, so the
 * fields are printed on Paystack receipts and invoices.
 */
export function OrgBillingCard({ org }: { org: AdvertiserOrgDto | undefined }) {
  const { getToken } = useAuth()
  const queryClient = useQueryClient()
  const [billingEmail, setBillingEmail] = useState("")
  const [taxPin, setTaxPin] = useState("")

  useEffect(() => {
    setBillingEmail(org?.billingEmail ?? "")
    setTaxPin(org?.taxPin ?? "")
  }, [org?.billingEmail, org?.taxPin])

  const save = useMutation({
    mutationFn: () =>
      updateOrg(getToken, {
        billingEmail: billingEmail.trim() || null,
        taxPin: taxPin.trim() || null,
      }),
    onSuccess: async () => {
      toast.success("Billing details saved")
      await queryClient.invalidateQueries({ queryKey: ["customer-org"] })
    },
    onError: (error: Error) => toast.error(error.message),
  })

  if (!orgCan(org, "billing:read")) return null

  const canWrite = orgCan(org, "billing:write")
  const dirty =
    billingEmail.trim() !== (org?.billingEmail ?? "") || taxPin.trim() !== (org?.taxPin ?? "")

  return (
    <SettingsCard
      split
      title="Billing details"
      description="Where invoices go, and the KRA PIN they're issued against."
      footer={
        canWrite ? (
          <BlockableButton
            size="sm"
            disabled={!dirty || save.isPending}
            loading={save.isPending}
            onClick={() => save.mutate()}
          >
            Save billing details
          </BlockableButton>
        ) : null
      }
    >
      <div className="grid gap-4 sm:grid-cols-2">
        <div className="space-y-1.5">
          <Label htmlFor="billing-email">Billing email</Label>
          <Input
            id="billing-email"
            type="email"
            value={billingEmail}
            onChange={(e) => setBillingEmail(e.target.value)}
            placeholder="finance@company.co.ke"
            disabled={!canWrite}
          />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="tax-pin">KRA PIN</Label>
          <Input
            id="tax-pin"
            value={taxPin}
            onChange={(e) => setTaxPin(e.target.value.toUpperCase())}
            placeholder="P051234567M"
            disabled={!canWrite}
          />
        </div>
      </div>
    </SettingsCard>
  )
}
