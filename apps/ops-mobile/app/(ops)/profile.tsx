import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { Button, Card, CardHeader, Divided, Icon, IconTile, LoadError, Pill, Row, Screen, Segmented, SkeletonRows, Text, TourTarget, type as typeScale, useUi } from "@workspace/mobile-ui"
import { formatDate, type PlatformFlagDto, type PlatformFlagKey } from "@workspace/ops-contracts"
import Constants from "expo-constants"
import { useRouter } from "expo-router"
import * as Updates from "expo-updates"
import { useState } from "react"
import { Alert, Linking, Pressable, Switch, View } from "react-native"

import { Avatar } from "@/components/app/header-actions"
import { SectionLabel } from "@/components/app/section-label"
import { ProfileSheet } from "@/components/settings/profile-sheet"
import { SignedInDevices } from "@/components/settings/signed-in-devices"
import { ConfirmDialog } from "@/components/ui/confirm-dialog"
import { checkForUpdateManually } from "@/lib/bootstrap-splash"
import { formatOpsError } from "@/lib/format-error"
import { API_URL, useCan, useOpsAccess, useOpsClient } from "@/lib/ops-client"
import { useSignOut } from "@/lib/use-ops-push"
import { usePageHeader } from "@/lib/page-header"
import { PERMISSION_LABELS } from "@/lib/permission-labels"
import { useTheme, type ThemeOption } from "@/lib/theme"
import { useStaff } from "@/lib/use-staff"

const THEMES: { value: ThemeOption; label: string }[] = [
  { value: "light", label: "Light" },
  { value: "dark", label: "Dark" },
  { value: "system", label: "Auto" },
]

const FLAG_COPY: Record<string, { label: string; detail: string }> = {
  deliveries: { label: "Deliveries", detail: "Shows the Deliveries preview screens to advertisers and drivers. Booking isn't built yet." },
  lifecycle_messages: { label: "Campaign messages", detail: "Tells advertisers when a campaign starts, is about to end and has ended, and sends feedback requests, weekly summaries and reminders to advertise again." },
  campaign_reports: { label: "Automatic reports", detail: "Emails advertisers a monthly report and one after each campaign, and lets them share a report by link." },
  invoice_payments: { label: "Pay invoices online", detail: "Lets customers pay an invoice with Paystack. Payments already open still go through when this is off." },
  artwork_changes: { label: "Replace artwork", detail: "Lets advertisers send new artwork for a running campaign. The old ad stays until the new one is marked as loaded." },
  campaign_copies: { label: "Duplicate, extend and add budget", detail: "Shows the buttons that start a new booking from an existing campaign." },
  holiday_greetings: { label: "Holiday greetings", detail: "Sends the greetings set up in Announcements, under Holidays, to advertisers and drivers." },
}

export default function AccountScreen() {
  usePageHeader("Account")
  const ui = useUi()
  const router = useRouter()
  const signOut = useSignOut()
  const { fullName, email, initials, imageUrl } = useStaff()
  const { role, permissions } = useOpsAccess()
  const { theme, setTheme } = useTheme()
  const can = useCan()
  const [checking, setChecking] = useState(false)
  const [signingOut, setSigningOut] = useState(false)
  const [editing, setEditing] = useState(false)
  const admin = role === "admin"

  async function checkForUpdates() {
    if (checking) return
    setChecking(true)
    const result = await checkForUpdateManually()
    setChecking(false)
    if (result.status === "unsupported") Alert.alert("Not available", "Update checks aren't available in this build.")
    else if (result.status === "up-to-date") Alert.alert("You're up to date", "You're running the latest version of the app.")
    else if (result.status === "error") Alert.alert("Couldn't check for updates", "Check your connection and try again.")
    else {
      Alert.alert("Update ready", "A new version has been downloaded. Restart now to use it?", [
        { text: "Later", style: "cancel" },
        { text: "Restart now", onPress: () => void Updates.reloadAsync() },
      ])
    }
  }

  return (
    <>
      <Screen>
        <View style={{ flexDirection: "row", alignItems: "center", gap: 14 }}>
          <Avatar initials={initials} imageUrl={imageUrl} size={56} />
          <View style={{ flex: 1, gap: 2 }}>
            <Text style={typeScale.section}>{fullName}</Text>
            {email ? <Text style={{ ...typeScale.meta, color: ui.muted }}>{email}</Text> : null}
            <View style={{ flexDirection: "row" }}>
              <Pill label={admin ? "Admin" : "Member"} />
            </View>
          </View>
          <Button kind="secondary" size="medium" label="Edit" onPress={() => setEditing(true)} />
        </View>

        <Card>
          <Text style={typeScale.card}>Your access</Text>
          <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6 }}>
            {admin ? <Pill label="Everything" /> : permissions.map((p) => <Pill key={p} label={PERMISSION_LABELS[p]} />)}
          </View>
          <Text style={{ ...typeScale.meta, color: ui.muted }}>
            {admin ? "Admins can open every section." : "Your tabs follow this. Ask an admin if something is missing."}
          </Text>
        </Card>

        <SectionLabel title="Settings" />
        <Card flush>
          <Divided inset={62}>
            <View style={{ flexDirection: "row", alignItems: "center", gap: 12, paddingHorizontal: 14, paddingVertical: 10, minHeight: 56 }}>
              <IconTile icon={theme === "dark" ? "moon" : "sun"} />
              <Text style={{ ...typeScale.row, flex: 1 }}>Appearance</Text>
              <Segmented options={THEMES} value={theme} onChange={setTheme} />
            </View>
            <Row icon="bell" title="My alerts" detail="Choose what reaches you by phone and email" onPress={() => router.push("/(ops)/settings/alerts" as never)} />
            <Row icon="smartphone" title="Push alerts" detail="Turn them on or off in your phone's settings" onPress={() => void Linking.openSettings()} />
            <Row icon="refresh-cw" title="App updates" detail={checking ? "Checking…" : `Version ${Constants.expoConfig?.version ?? "unknown"}`} onPress={() => void checkForUpdates()} />
            <TourTarget id="profile-tour">
              <Row icon="play-circle" title="Product tour" detail="Short guides to each part of the app" onPress={() => router.push("/(ops)/tour")} />
            </TourTarget>
            <Row icon="file-text" title="Privacy policy" onPress={() => router.push("/legal/privacy")} />
            <Row icon="file-text" title="Terms of use" onPress={() => router.push("/legal/terms")} />
            {admin ? <Row icon="eye" title="Alert previews" detail="How each push looks on this phone" onPress={() => router.push("/(ops)/notification-preview")} /> : null}
          </Divided>
        </Card>

        {can(["flags"]) ? <PlatformFlags /> : null}

        <SignedInDevices />

        <Card flush>
          <Pressable
            onPress={() => setSigningOut(true)}
            accessibilityRole="button"
            style={({ pressed }) => ({ flexDirection: "row", alignItems: "center", gap: 12, paddingHorizontal: 14, minHeight: 56, backgroundColor: pressed ? ui.hairline : undefined })}
          >
            <IconTile tone="bad">
              <Icon name="log-out" size={18} color={ui.bad} />
            </IconTile>
            <Text style={{ ...typeScale.row, color: ui.bad }}>Sign out</Text>
          </Pressable>
        </Card>
        <Text style={{ ...typeScale.small, color: ui.muted, textAlign: "center" }}>Connected to {API_URL.replace(/^https?:\/\//, "")}</Text>
      </Screen>
      {editing ? <ProfileSheet onClose={() => setEditing(false)} /> : null}
      <ConfirmDialog
        visible={signingOut}
        title="Sign out"
        message="You'll need to sign in again to use Admobi Ops on this phone."
        confirmLabel="Sign out"
        destructive
        onConfirm={() => {
          setSigningOut(false)
          void signOut()
        }}
        onCancel={() => setSigningOut(false)}
      />
    </>
  )
}

/** Switches that change what advertisers and drivers see, for whoever holds the settings permission. */
function PlatformFlags() {
  const client = useOpsClient()
  const queryClient = useQueryClient()
  const query = useQuery({ queryKey: ["platform-flags"], queryFn: () => client.flags.list() })
  const toggle = useMutation({
    mutationFn: (flag: PlatformFlagDto) => client.flags.update({ key: flag.key as PlatformFlagKey, enabled: !flag.enabled }),
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: ["platform-flags"] }),
    onError: (error) => Alert.alert("Couldn't change that", formatOpsError(error, API_URL)),
  })
  if (query.error && !query.data) return <LoadError message={formatOpsError(query.error, API_URL)} onRetry={() => void query.refetch()} />
  return (
    <TourTarget id="profile-switches">
      <Card flush>
        <CardHeader title="Platform switches" />
        {!query.data ? (
          <SkeletonRows count={1} />
        ) : (
          <Divided>
            {query.data.items.map((flag) => {
              const copy = FLAG_COPY[flag.key] ?? { label: flag.key, detail: "" }
              const changed = flag.updated_by_email ? `Turned ${flag.enabled ? "on" : "off"} by ${flag.updated_by_email}, ${formatDate(flag.updated_at)}` : "Never changed"
              return (
                <Row
                  key={flag.key}
                  title={copy.label}
                  detail={[copy.detail, changed].filter(Boolean).join("\n")}
                  trailing={
                    <Switch
                      value={flag.enabled}
                      onValueChange={() => toggle.mutate(flag)}
                      disabled={toggle.isPending}
                      accessibilityLabel={copy.label}
                    />
                  }
                />
              )
            })}
          </Divided>
        )}
      </Card>
    </TourTarget>
  )
}
