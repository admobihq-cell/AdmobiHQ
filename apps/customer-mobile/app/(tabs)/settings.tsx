import { useAuth, useUser } from "@clerk/expo"
import { useScrollToTop } from "@react-navigation/native"
import Constants from "expo-constants"
import { useRouter } from "expo-router"
import * as Updates from "expo-updates"
import * as WebBrowser from "expo-web-browser"
import { useRef, useState } from "react"
import { Alert, Pressable, type ScrollView, View } from "react-native"
import {
  Button,
  Card,
  Chip,
  Divided,
  Icon,
  Pill,
  Row,
  Screen,
  Sheet,
  TabHeader,
  Text,
  TourTarget,
  radii,
  type,
  useUi,
  type IconName,
} from "@workspace/mobile-ui"
import { LEGAL_DOCUMENTS } from "@workspace/ops-contracts/legal"

import { UserAvatar, initialsOf } from "@/components/settings/user-avatar"
import { checkForUpdateManually } from "@/lib/bootstrap-splash"
import { EXPO_PUBLIC_APP_URL } from "@/lib/env"
import type { ThemeOption } from "@/lib/theme/palettes"
import { useTheme } from "@/lib/theme/provider"
import { useOrgPermissions } from "@/lib/use-org"

const THEMES: { key: ThemeOption; label: string }[] = [
  { key: "system", label: "Same as phone" },
  { key: "light", label: "Light" },
  { key: "dark", label: "Dark" },
]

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
  const { org, can } = useOrgPermissions()
  const { theme, setTheme } = useTheme()
  const [choosingTheme, setChoosingTheme] = useState(false)
  const [checking, setChecking] = useState(false)

  const name = [user?.firstName, user?.lastName].filter(Boolean).join(" ")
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
    Alert.alert("Sign out?", "You'll need to sign in again to see your campaigns.", [
      { text: "Cancel", style: "cancel" },
      { text: "Sign out", style: "destructive", onPress: () => void signOut() },
    ])

  return (
    <>
      <Screen header={<TabHeader title="Account" />} scrollRef={scrollRef}>
        <Pressable
          onPress={() => router.push("/settings/account")}
          accessibilityRole="button"
          accessibilityLabel={`${name || "Your profile"}, open profile and sign-in`}
          style={({ pressed }) => ({ flexDirection: "row", alignItems: "center", gap: 14, minHeight: 60, opacity: pressed ? 0.8 : 1 })}
        >
          <UserAvatar imageUrl={user?.imageUrl} name={name || email} size={56} solid />
          <View style={{ flex: 1, gap: 4, alignItems: "flex-start" }}>
            <Text style={type.section} numberOfLines={1}>
              {name || "Add your name"}
            </Text>
            {org?.myRoleName ? <Pill label={org.myRoleName} /> : null}
          </View>
          <Icon name="chevron-right" />
        </Pressable>

        {org ? (
          <Pressable
            onPress={() => router.push("/settings/team")}
            accessibilityRole="button"
            style={({ pressed }) => ({ opacity: pressed ? 0.85 : 1 })}
          >
            <Card style={{ flexDirection: "row", alignItems: "center", gap: 12 }}>
              <View style={{ flex: 1, gap: 2 }}>
                <Text style={{ ...type.meta, color: ui.muted }}>Your organization</Text>
                <Text style={type.section}>{org.name || "Your organization"}</Text>
                <Text style={{ ...type.meta, fontWeight: "600" }}>
                  {org.memberCount} member{org.memberCount === 1 ? "" : "s"}
                  {can("team:manage") ? " · manage team" : ""}
                </Text>
              </View>
              <View
                style={{
                  width: 52,
                  height: 52,
                  borderRadius: radii.button,
                  backgroundColor: ui.ink,
                  alignItems: "center",
                  justifyContent: "center",
                }}
              >
                <Text style={{ ...type.card, color: ui.onInk }}>{initialsOf(org.name) || "A"}</Text>
              </View>
            </Card>
          </Pressable>
        ) : null}

        <Group
          title="Settings"
          items={[
            { icon: "users", title: "Team and roles", detail: "Members, invites and permissions", onPress: () => router.push("/settings/team") },
            ...(can("activity:read")
              ? [{ icon: "clock" as const, title: "Activity", detail: "Who changed what", onPress: () => router.push("/settings/activity") }]
              : []),
            ...(can("billing:read")
              ? [
                  {
                    icon: "file-text" as const,
                    title: "Billing details",
                    detail: "Invoice email and KRA PIN",
                    onPress: () => router.push("/settings/billing-details"),
                  },
                ]
              : []),
            { icon: "bell", title: "Notifications", detail: "Alerts on this phone", onPress: () => router.push("/settings/notifications") },
            {
              icon: "moon",
              title: "Appearance",
              detail: THEMES.find((t) => t.key === theme)?.label,
              onPress: () => setChoosingTheme(true),
            },
          ]}
        />

        <Group
          title="Help"
          items={[
            { icon: "help-circle", title: "Help and support", detail: "Ask us anything", onPress: () => router.push("/settings/support") },
            {
              icon: "external-link",
              title: "Open on the web",
              onPress: () => void WebBrowser.openBrowserAsync(EXPO_PUBLIC_APP_URL ?? "https://app.admobihq.com"),
            },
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
          Admobi {Constants.expoConfig?.version ? `v${Constants.expoConfig.version}` : ""}
        </Text>
      </Screen>

      <Sheet visible={choosingTheme} onClose={() => setChoosingTheme(false)} title="Appearance">
        <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
          {THEMES.map((t) => (
            <Chip key={t.key} check label={t.label} selected={theme === t.key} onPress={() => setTheme(t.key)} />
          ))}
        </View>
      </Sheet>
    </>
  )
}
