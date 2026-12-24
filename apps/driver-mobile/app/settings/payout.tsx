import { useRouter } from "expo-router"
import { View } from "react-native"
import { Button, Card, Divided, IconTile, InfoRow, Text, TourTarget, type, useUi } from "@workspace/mobile-ui"
import { payoutDestinationLabel } from "@workspace/ops-contracts"

import { AskToChange } from "@/components/settings/ask-to-change"
import { ProfileState } from "@/components/settings/profile-state"
import { canEditProfile } from "@/lib/driver-profile"

/** Where the money goes. Once approved it's changed on its own screen, after checking it's really them. */
export default function PayoutDetailsScreen() {
  const ui = useUi()
  const router = useRouter()
  return (
    <ProfileState>
      {(profile) => {
        const to = payoutDestinationLabel(profile)
        const bank = profile.payout_method === "bank"
        return (
          <>
            <Card>
              <TourTarget id="payout-destination" style={{ flexDirection: "row", alignItems: "center", gap: 12 }}>
                <View style={{ flex: 1, gap: 2 }}>
                  <Text style={{ ...type.meta, color: ui.muted }}>Payouts go to</Text>
                  <Text style={type.section}>{to ?? "Not set up yet"}</Text>
                </View>
                <IconTile icon={bank ? "home" : "smartphone"} />
              </TourTarget>
              {bank && to ? (
                <Text style={{ ...type.body, color: ui.muted }}>
                  Paid into your bank account each month. Banks can take a day or two to show it.
                </Text>
              ) : to ? (
                <Text style={{ ...type.body, color: ui.muted }}>
                  Sent to your phone each month. It should be registered to M-Pesa in your own name.
                </Text>
              ) : null}
            </Card>
            {to ? (
              <Card flush>
                <Divided>
                  <InfoRow label="Method" value={bank ? "Bank account" : "M-Pesa"} />
                  {bank ? <InfoRow label="Bank" value={profile.payout_bank_name ?? "Not added"} /> : null}
                  <InfoRow label="Name" value={profile.full_name ?? "Not added"} />
                </Divided>
              </Card>
            ) : null}
            {canEditProfile(profile) ? (
              <Button label={to ? "Change payout details" : "Add payout details"} onPress={() => router.push("/profile-setup/tax-payout")} />
            ) : profile.status === "approved" ? (
              <TourTarget id="payout-change">
                <Button kind="secondary" label="Change payout details" onPress={() => router.push("/settings/change-payout")} />
              </TourTarget>
            ) : (
              <AskToChange
                category="billing"
                subject="Change my payout details"
                detail="We're checking your application now, so these are locked. You can change them yourself once you're approved, or ask us today."
              />
            )}
          </>
        )
      }}
    </ProfileState>
  )
}
