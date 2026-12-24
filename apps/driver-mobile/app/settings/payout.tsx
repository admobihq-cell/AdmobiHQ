import { useRouter } from "expo-router"
import { View } from "react-native"
import { Button, Card, Divided, IconTile, InfoRow, Text, type, useUi } from "@workspace/mobile-ui"
import { payoutDestinationLabel } from "@workspace/ops-contracts"

import { AskToChange } from "@/components/settings/ask-to-change"
import { ProfileState } from "@/components/settings/profile-state"
import { canEditProfile } from "@/lib/driver-profile"

/** Where the money goes. Read-only once approved: the API refuses changes, so a stolen phone can't redirect a payout. */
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
              <View style={{ flexDirection: "row", alignItems: "center", gap: 12 }}>
                <View style={{ flex: 1, gap: 2 }}>
                  <Text style={{ ...type.meta, color: ui.muted }}>Payouts go to</Text>
                  <Text style={type.section}>{to ?? "Not set up yet"}</Text>
                </View>
                <IconTile icon={bank ? "home" : "smartphone"} />
              </View>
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
            ) : (
              <AskToChange
                category="billing"
                subject="Change my payout details"
                detail="To keep your money safe, only the Admobi team can change where it goes. Tell us the new number or account and we'll check it's you."
              />
            )}
          </>
        )
      }}
    </ProfileState>
  )
}
