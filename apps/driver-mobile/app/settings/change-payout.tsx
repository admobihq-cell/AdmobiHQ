import { useMutation, useQueryClient } from "@tanstack/react-query"
import { Redirect, useRouter } from "expo-router"
import { View } from "react-native"
import { Button, LoadError, Notice, Screen, Text, type, useUi } from "@workspace/mobile-ui"
import { driverPayoutDetailsSchema, type DriverProfileDto } from "@workspace/ops-contracts"

import { SkeletonProfile } from "@/components/app/skeleton"
import { usePayoutFields } from "@/components/payouts/payout-fields"
import { IdentityCheckCancelled, useIdentityCheck } from "@/components/settings/identity-check"
import { DRIVER_PROFILE_KEY, changePayoutDetails, useDriverProfile } from "@/lib/driver-profile"

/** An approved driver changes where their payouts go. The API asks for a fresh identity check, so a stolen phone can't. */
export default function ChangePayoutScreen() {
  const ui = useUi()
  const router = useRouter()
  const queryClient = useQueryClient()
  const { profile, error, refetch, getToken } = useDriverProfile()
  const { confirm, sheet } = useIdentityCheck()
  const { form, missing: missingField, fields } = usePayoutFields(profile, getToken)
  // Someone already approved can't be paid by a typed name: Paystack needs the bank's code.
  const missing = missingField ?? (form.method === "bank" && !form.bankCode ? "Pick your bank from the list" : null)

  const save = useMutation({
    mutationFn: async (): Promise<DriverProfileDto> => {
      const parsed = driverPayoutDetailsSchema.safeParse(
        form.method === "bank"
          ? { payout_method: "bank", payout_bank_code: form.bankCode, payout_bank_account: form.bankAccount }
          : { payout_method: "mpesa", payout_mpesa_msisdn: form.mpesaNumber },
      )
      if (!parsed.success) throw new Error(parsed.error.issues[0]!.message)
      return changePayoutDetails(await confirm(), parsed.data)
    },
    onSuccess: (updated) => {
      queryClient.setQueryData(DRIVER_PROFILE_KEY, updated)
      if (router.canGoBack()) router.back()
      else router.replace("/settings/payout")
    },
  })

  if (profile && profile.status !== "approved") return <Redirect href="/settings/payout" />
  const problem = save.error && !(save.error instanceof IdentityCheckCancelled) ? save.error.message : null
  return (
    <>
      <Screen
        footer={
          profile ? (
            <View style={{ flex: 1, gap: 8 }}>
              <Button sends label="Save" disabled={Boolean(missing)} loading={save.isPending} onPress={() => save.mutate()} />
              <Text style={{ ...type.meta, color: ui.muted, textAlign: "center" }}>
                {missing ?? "We'll check it's you before saving."}
              </Text>
            </View>
          ) : undefined
        }
      >
        {profile ? (
          <>
            <Notice
              tone="neutral"
              icon="info"
              title="This is where all your next payouts go"
              detail="Including any that are saved but not sent yet. We'll email you when it changes."
            />
            {fields}
            {problem ? <LoadError message={problem} /> : null}
          </>
        ) : error ? (
          <LoadError message="We couldn't load your details. Check your connection and try again." onRetry={() => void refetch()} />
        ) : (
          <SkeletonProfile />
        )}
      </Screen>
      {sheet}
    </>
  )
}
