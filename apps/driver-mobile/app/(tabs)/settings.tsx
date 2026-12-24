import { useAuth, useUser } from "@clerk/expo"
import { useScrollToTop } from "@react-navigation/native"
import Constants from "expo-constants"
import { useRouter } from "expo-router"
import * as Updates from "expo-updates"
import { useRef, useState } from "react"
import { Alert, Pressable, type ScrollView, View } from "react-native"
import {
  Button,
  Card,
  Divided,
  Icon,
  IconTile,
  Pill,
  Row,
  Screen,
  TabHeader,
  Text,
  TourTarget,
  type,
  useUi,
  type IconName,
} from "@workspace/mobile-ui"
import { payoutDestinationLabel } from "@workspace/ops-contracts"
import { LEGAL_DOCUMENTS } from "@workspace/ops-contracts/legal"

import { VERIFICATION } from "@/components/profile-setup/verification-status"
import { UserAvatar } from "@/components/settings/user-avatar"
import { checkForUpdateManually } from "@/lib/bootstrap-splash"
import { useDriverProfile } from "@/lib/driver-profile"

type Item = { icon: IconName; title: string; detail?: string; tourId?: string; onPress: () => void }

function Group({ title, items }: { title: string; items: Item[] }) {
  return (
    <View style={{ gap: 8 }}>
      <Text style={type.section} accessibilityRole="header">
        {title}
      </Text>
      <Card flush>
        <Divided inset={66}>
          {items.map(({ tourId, ...item }) =>
            tourId ? (
              <TourTarget key={item.title} id={tourId}>
                <Row {...item} />
              </TourTarget>
            ) : (
              <Row key={item.title} {...item} />
            ),
          )}
        </Divided>
      </Card>
    </View>
  )
}

export default function AccountScreen() {
  const ui = useUi()
  const router = useRouter()
  const scrollRef = useRef<ScrollView>(null)
  useScrollToTop(scrollRef)
  const { user } = useUser()
  const { signOut } = useAuth()
  const { profile } = useDriverProfile()
  const status = profile ? VERIFICATION[profile.status] : undefined
  const destination = profile ? payoutDestinationLabel(profile) : null
  const [checking, setChecking] = useState(false)

  const name = user?.fullName || profile?.full_name
  const email = user?.primaryEmailAddress?.emailAddress

  async function checkForUpdates() {
    if (checking) return
    setChecking(true)
    const result = await checkForUpdateManually()
    setChecking(false)
    if (result.status === "downloaded") {
      Alert.alert("Update ready", "Restart now to use the new version?", [
        { text: "Later", style: "cancel" },
        { text: "Restart now", onPress: () => void Updates.reloadAsync() },
      ])
    } else if (result.status === "up-to-date") Alert.alert("You're up to date", "This is the latest version of the app.")
    else if (result.status === "unsupported") Alert.alert("Not available", "This build doesn't get updates this way.")
    else Alert.alert("Couldn't check for updates", "Check your connection and try again.")
  }

  const confirmSignOut = () =>
    Alert.alert("Sign out?", "You'll stop getting payout and safety notifications on this phone until you sign back in.", [
      { text: "Cancel", style: "cancel" },
      { text: "Sign out", style: "destructive", onPress: () => void signOut() },
    ])

  return (
    <Screen header={<TabHeader title="Account" />} scrollRef={scrollRef}>
        <Pressable
          onPress={() => router.push("/settings/profile")}
          accessibilityRole="button"
          accessibilityLabel={`${name || "Your profile"}, open personal info`}
          style={({ pressed }) => ({ flexDirection: "row", alignItems: "center", gap: 14, minHeight: 60, opacity: pressed ? 0.8 : 1 })}
        >
          <UserAvatar imageUrl={user?.imageUrl} name={name || email} size={56} solid />
          <View style={{ flex: 1, gap: 4, alignItems: "flex-start" }}>
            <Text style={type.section} numberOfLines={1}>
              {name || "Add your name"}
            </Text>
            {status ? <Pill tone={status.tone} label={status.label} /> : null}
          </View>
          <Icon name="chevron-right" />
        </Pressable>

        <Pressable
          onPress={() => router.push("/settings/payout")}
          accessibilityRole="button"
          accessibilityLabel={`Payouts go to ${destination ?? "nowhere yet"}. Open payout details`}
          style={({ pressed }) => ({ opacity: pressed ? 0.85 : 1 })}
        >
          <TourTarget id="account-payout">
            <Card style={{ flexDirection: "row", alignItems: "center", gap: 12 }}>
              <View style={{ flex: 1, gap: 2 }}>
                <Text style={{ ...type.meta, color: ui.muted }}>Payouts go to</Text>
                <Text style={type.section}>{destination ?? "Not set up yet"}</Text>
                <Text style={{ ...type.meta, fontWeight: "600" }}>Payout details</Text>
              </View>
              <IconTile icon={profile?.payout_method === "bank" ? "home" : "smartphone"} />
            </Card>
          </TourTarget>
        </Pressable>

        <Group
          title="Settings"
          items={[
            { icon: "user", title: "Personal info", onPress: () => router.push("/settings/profile") },
            { icon: "shield", title: "Verification and documents", detail: status?.label, onPress: () => router.push("/settings/account") },
            { icon: "lock", title: "Sign-in and security", detail: "Email code, Google, devices", onPress: () => router.push("/settings/security") },
            { icon: "sliders", title: "Preferences", detail: "Appearance, notifications, deliveries", onPress: () => router.push("/settings/preferences") },
          ]}
        />

        <Group
          title="Help"
          items={[
            { icon: "help-circle", title: "Ask the Admobi team", detail: "Your requests and replies", onPress: () => router.push("/settings/support") },
            { icon: "alert-triangle", title: "Get help now (SOS)", detail: "Accident, breakdown or danger", onPress: () => router.push("/sos") },
            { icon: "play-circle", title: "Product tour", detail: "Short guides to each part of the app", tourId: "account-tour", onPress: () => router.push("/tour") },
            { icon: "refresh-cw", title: "Check for updates", detail: checking ? "Checking…" : undefined, onPress: () => void checkForUpdates() },
          ]}
        />

        <Group
          title="Privacy and legal"
          items={[
            { icon: "shield", title: "Your data", detail: "Download, correct or delete it", onPress: () => router.push("/settings/data") },
            ...LEGAL_DOCUMENTS.map((doc) => ({
              icon: "file-text" as const,
              title: doc.title,
              onPress: () => router.push(`/legal/${doc.slug}`),
            })),
          ]}
        />

        <Button kind="secondary" icon="log-out" label="Sign out" onPress={confirmSignOut} />
        <Text style={{ ...type.meta, color: ui.muted, textAlign: "center" }}>
          Admobi Driver {Constants.expoConfig?.version ? `v${Constants.expoConfig.version}` : ""}
        </Text>
    </Screen>
  )
}
