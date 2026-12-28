"use client"

import { useMutation, useQueryClient } from "@tanstack/react-query"
import { useRouter } from "next/navigation"
import { toast } from "sonner"
import { driverPayoutDetailsSchema, type DriverProfileDto } from "@workspace/ops-contracts"

import { Button } from "@workspace/ui/components/button"

import { usePayoutFields } from "@/components/payouts/payout-fields"
import type { GetToken } from "@/lib/driver-profile-client"
import { expireDriverProfile } from "@/lib/live-actions"
import { isVerificationCancelled, useVerifiedPrivacyRequest } from "@/lib/privacy-request"

/**
 * An approved driver changes where their payouts go. On the page rather than in a dialog, because
 * Clerk's "confirm it's you" dialog opens over it and a dialog of ours would hold the keyboard focus.
 */
export function ChangePayoutForm({
  profile,
  getToken,
  onDone,
}: {
  profile: DriverProfileDto
  getToken: GetToken
  onDone: () => void
}) {
  const queryClient = useQueryClient()
  const router = useRouter()
  const request = useVerifiedPrivacyRequest()
  const { form, complete, fields } = usePayoutFields(profile, getToken)

  const save = useMutation({
    mutationFn: async (): Promise<DriverProfileDto> => {
      const parsed = driverPayoutDetailsSchema.safeParse(
        form.method === "bank"
          ? { payout_method: "bank", payout_bank_code: form.bankCode, payout_bank_account: form.bankAccount }
          : { payout_method: "mpesa", payout_mpesa_msisdn: form.mpesaMsisdn },
      )
      if (!parsed.success) throw new Error(parsed.error.issues[0]!.message)
      const body = await request("/v1/driver/payout-details", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(parsed.data),
      })
      return JSON.parse(await body.text())
    },
    onSuccess: (updated) => {
      queryClient.setQueryData(["driver-profile"], updated)
      // The pages keep their own copy for five minutes: it would still show the old destination.
      void expireDriverProfile().then(() => router.refresh()).catch(() => undefined)
      toast.success("Payout details changed")
      onDone()
    },
  })
  const problem = save.error && !isVerificationCancelled(save.error) ? save.error.message : null

  return (
    <form
      className="space-y-4 rounded-lg border border-border p-4"
      onSubmit={(event) => {
        event.preventDefault()
        save.mutate()
      }}
    >
      <p className="text-sm text-muted-foreground">
        All your next payouts go here, including any that are saved but not sent yet. We&apos;ll check it&apos;s you
        before saving, and email you when it changes.
      </p>
      {fields}
      {problem ? (
        <p role="alert" className="text-sm text-destructive">
          {problem}
        </p>
      ) : null}
      <div className="flex gap-2">
        <Button type="submit" size="sm" disabled={!complete} loading={save.isPending} loadingText="Saving…">
          Save
        </Button>
        <Button type="button" size="sm" variant="outline" disabled={save.isPending} onClick={onDone}>
          Cancel
        </Button>
      </div>
    </form>
  )
}
