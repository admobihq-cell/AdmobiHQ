import { useAuth, useUser } from "@clerk/expo"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { useRouter } from "expo-router"
import { useState } from "react"
import { Alert, View } from "react-native"
import {
  Button,
  Card,
  CardHeader,
  Divided,
  LoadError,
  Pill,
  Row,
  Screen,
  Sheet,
  SkeletonRows,
  Text,
  TourTarget,
  type,
  useUi,
} from "@workspace/mobile-ui"

import { IdentityCheckCancelled, useIdentityCheck } from "@/components/settings/identity-check"
import { TypeDeleteSheet } from "@/components/settings/type-delete-sheet"
import { UserAvatar } from "@/components/settings/user-avatar"
import { Field } from "@/components/ui/field"
import { clerkErrorMessage } from "@/lib/auth/clerk-error"
import { goToTab } from "@/lib/navigation"
import { resetQueryCache } from "@/lib/query-client"
import { useTokenGetter } from "@/lib/auth/use-token-getter"
import { authedFetch } from "@/lib/campaigns-client"
import { deleteOrganization, getOrgDeletionStatus, leaveOrganization } from "@/lib/org-client"
import { formatRelativeTime } from "@/lib/notifications-data"
import { useOrg } from "@/lib/use-org"

type SessionActivity = { browserName?: string; deviceType?: string; isMobile?: boolean; city?: string; country?: string }

function deviceName(activity: SessionActivity | undefined): string {
  if (activity?.browserName) return `${activity.browserName} · ${activity.isMobile ? "Mobile" : "Desktop"}`
  if (activity?.isMobile) return "Mobile app"
  return activity?.deviceType || "Unknown device"
}

const count = (n: number | undefined, noun: string) => (n ? `${n} ${noun}${n === 1 ? "" : "s"}` : null)

export default function ProfileScreen() {
  const ui = useUi()
  const router = useRouter()
  const queryClient = useQueryClient()
  const getToken = useTokenGetter()
  const { user } = useUser()
  const { sessionId, signOut } = useAuth()
  const org = useOrg().data
  const { confirm, sheet } = useIdentityCheck()

  const [editing, setEditing] = useState(false)
  const [firstName, setFirstName] = useState("")
  const [lastName, setLastName] = useState("")
  const [username, setUsername] = useState("")
  const [deleting, setDeleting] = useState<"account" | "organization" | null>(null)

  const deletion = useQuery({
    queryKey: ["customer-org-deletion-status"],
    queryFn: () => getOrgDeletionStatus(getToken),
    retry: false,
  })
  const sessions = useQuery({
    queryKey: ["customer-sessions", user?.id],
    queryFn: async () => {
      // Clerk hands back the same list again, with a revoked session marked rather than gone.
      const list = (await user!.getSessions()).filter((s) => s.status === "active")
      return list.map((s) => ({
        id: s.id,
        device: deviceName(s.latestActivity),
        mobile: Boolean(s.latestActivity?.isMobile),
        place: [s.latestActivity?.city, s.latestActivity?.country].filter(Boolean).join(", "),
        lastActive: s.lastActiveAt.toISOString(),
        revoke: () => s.revoke(),
      }))
    },
    enabled: Boolean(user),
    // Holds functions, so it can't come back from the saved copy.
    gcTime: 0,
  })

  const saveName = useMutation({
    mutationFn: () => user!.update({ firstName: firstName.trim(), lastName: lastName.trim(), username: username.trim() || undefined }),
    onSuccess: () => setEditing(false),
  })
  const revoke = useMutation({
    mutationFn: (row: { revoke: () => Promise<unknown> }) => row.revoke(),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["customer-sessions", user?.id] }),
    onError: () => Alert.alert("Couldn't sign out that device", "Check your connection and try again."),
  })

  const leave = useMutation({
    mutationFn: () => leaveOrganization(getToken),
    onSuccess: () => {
      // The campaigns, wallet and media on screen all belonged to it.
      void resetQueryCache()
      goToTab(router, "/(tabs)")
    },
    onError: (err: Error) => Alert.alert("Couldn't leave", err.message),
  })
  const onDeleteError = (err: Error) => {
    if (!(err instanceof IdentityCheckCancelled)) Alert.alert("Couldn't delete", err.message)
  }
  const deleteOrg = useMutation({
    mutationFn: async () => deleteOrganization(await confirm()),
    onSuccess: () => {
      void resetQueryCache()
      Alert.alert("Organization deleted", "You can now delete your own account too, if you want to.")
    },
    onError: onDeleteError,
  })
  // Through the API, not user.delete(): the server checks you aren't the only owner and removes our
  // own records before the sign-in goes.
  const deleteAccount = useMutation({
    mutationFn: async () => {
      await authedFetch(await confirm(), "/v1/customer/privacy/account", { method: "DELETE" })
    },
    // The sign-in no longer exists, so ending the session can fail; it's gone either way.
    onSuccess: () => signOut().catch(() => {}),
    onError: onDeleteError,
  })

  const email = user?.primaryEmailAddress?.emailAddress
  const verified = user?.primaryEmailAddress?.verification?.status === "verified"
  const phone = user?.primaryPhoneNumber?.phoneNumber
  const google = user?.externalAccounts?.find((a) => a.provider === "google")
  const name = [user?.firstName, user?.lastName].filter(Boolean).join(" ")
  const members = org?.memberCount ?? 1
  const status = deletion.data
  const soleOwner = status?.isSoleOwner === true
  const left = [count(status?.campaignCount, "campaign"), count(status?.supportCaseCount, "support request")]
    .filter(Boolean)
    .join(" and ")

  const confirmLeave = () =>
    Alert.alert(
      `Leave ${org?.name || "this organization"}?`,
      "You'll lose access to its campaigns, reports and activity straight away. An admin can invite you again later.",
      [
        { text: "Cancel", style: "cancel" },
        { text: "Leave", style: "destructive", onPress: () => leave.mutate() },
      ],
    )

  return (
    <>
      <Screen>
        <TourTarget id="account-profile" style={{ flexDirection: "row", alignItems: "center", gap: 14, paddingVertical: 4 }}>
          <UserAvatar imageUrl={user?.imageUrl} name={name || email} size={56} solid />
          <View style={{ flex: 1, gap: 2 }}>
            <Text style={type.section}>{name || "Add your name"}</Text>
            <Text style={{ ...type.meta, color: ui.muted }}>{email ?? "Signed in"}</Text>
            {user?.username ? <Text style={{ ...type.meta, color: ui.muted }}>@{user.username}</Text> : null}
          </View>
          <Button
            kind="secondary"
            size="medium"
            label="Edit"
            disabled={!user}
            onPress={() => {
              setFirstName(user?.firstName ?? "")
              setLastName(user?.lastName ?? "")
              setUsername(user?.username ?? "")
              saveName.reset()
              setEditing(true)
            }}
          />
        </TourTarget>

        <Card flush>
          <CardHeader title="How you sign in" />
          <Divided inset={66}>
            <Row
              icon="mail"
              title="Emailed code"
              detail={email}
              trailing={verified ? <Pill tone="good" label="Verified" /> : undefined}
            />
            <Row icon="globe" title="Google" detail={google ? (google.emailAddress ?? "Connected") : "Not connected"} />
            {phone ? <Row icon="phone" title="Phone" detail={phone} /> : null}
            {user ? (
              <Row
                icon="shield"
                title="Two-factor sign-in"
                detail={user.twoFactorEnabled ? "On" : "Off. You sign in without a password, so there isn't one to protect."}
              />
            ) : null}
          </Divided>
        </Card>

        <Card flush>
          <CardHeader title="Where you're signed in" />
          {sessions.isError ? (
            <LoadError message="We couldn't check your devices." onRetry={() => void sessions.refetch()} />
          ) : !sessions.data ? (
            <SkeletonRows count={2} end="button" />
          ) : (
            <Divided inset={66}>
              {sessions.data.map((s) => (
                <Row
                  key={s.id}
                  icon={s.mobile ? "smartphone" : "monitor"}
                  title={s.device}
                  detail={[s.place, `active ${formatRelativeTime(s.lastActive).toLowerCase()}`].filter(Boolean).join(" · ")}
                  trailing={
                    s.id === sessionId ? (
                      <Pill label="This phone" />
                    ) : (
                      <Button
                        kind="secondary"
                        size="medium"
                        label="Sign out"
                        loading={revoke.isPending && revoke.variables === s}
                        onPress={() => revoke.mutate(s)}
                      />
                    )
                  }
                />
              ))}
            </Divided>
          )}
        </Card>

        {org && !soleOwner ? (
          <Card>
            <Text style={type.card}>{org.name || "Your organization"}</Text>
            <Text style={{ ...type.body, color: ui.muted }}>
              {org.isOwner
                ? "You own this organization. Make someone else the owner before you leave."
                : "Leaving ends your access to its campaigns, reports and activity straight away."}
            </Text>
            {org.isOwner ? (
              <Button kind="secondary" size="medium" label="Change the owner" onPress={() => router.push("/settings/team")} />
            ) : (
              <Button kind="secondary" size="medium" label="Leave organization" loading={leave.isPending} onPress={confirmLeave} />
            )}
          </Card>
        ) : null}

        {soleOwner ? (
          <Card>
            <Text style={type.card}>Delete organization</Text>
            <Text style={{ ...type.body, color: ui.muted }}>
              {status?.orgDeletionBlockedReason ??
                `Removes ${members === 1 ? "your" : `all ${members} members'`} access, pending invitations and billing details. This can't be undone.`}
            </Text>
            <Button
              kind="secondary"
              size="medium"
              label="Delete organization"
              disabled={Boolean(status?.orgDeletionBlockedReason)}
              loading={deleteOrg.isPending}
              onPress={() => setDeleting("organization")}
            />
          </Card>
        ) : null}

        <Card>
          <Text style={type.card}>Delete your account</Text>
          <Text style={{ ...type.body, color: ui.muted }}>
            {soleOwner
              ? "You're the only owner. Delete the organization or make someone else the owner first."
              : "Removes your sign-in and profile for good. Campaigns already booked stay on record for billing and reporting."}
          </Text>
          {soleOwner ? (
            <Button kind="secondary" size="medium" label="Change the owner" onPress={() => router.push("/settings/team")} />
          ) : (
            <Button
              kind="danger"
              size="medium"
              label="Delete account"
              disabled={!status || !status.canDeleteAccount}
              loading={deleteAccount.isPending}
              onPress={() => setDeleting("account")}
            />
          )}
          {deletion.isError ? (
            <LoadError message="We couldn't check whether your account can be deleted." onRetry={() => void deletion.refetch()} />
          ) : null}
        </Card>
      </Screen>

      <Sheet
        visible={editing}
        onClose={() => setEditing(false)}
        title="Your profile"
        footer={
          <Button
            label="Save"
            loading={saveName.isPending}
            disabled={!firstName.trim() || !lastName.trim()}
            onPress={() => saveName.mutate()}
          />
        }
      >
        <Field label="First name" value={firstName} onChangeText={setFirstName} autoComplete="given-name" />
        <Field
          label="Last name"
          value={lastName}
          onChangeText={setLastName}
          autoComplete="family-name"
        />
        <Field
          label="Username"
          value={username}
          onChangeText={setUsername}
          autoCapitalize="none"
          autoCorrect={false}
          autoComplete="username-new"
          problem={saveName.error ? clerkErrorMessage(saveName.error, "We couldn't save that. Check your connection and try again.") : null}
        />
      </Sheet>

      {deleting === "organization" ? (
        <TypeDeleteSheet
          title="Delete this organization?"
          label="Delete organization"
          detail={[
            "This removes the team and everyone's membership.",
            members === 1 ? "You'll get a confirmation email." : `All ${members} members will be emailed.`,
            left ? `${left} will no longer be reachable from any Admobi account, so save what you need first.` : "",
          ]
            .filter(Boolean)
            .join(" ")}
          onClose={() => setDeleting(null)}
          onConfirm={() => {
            setDeleting(null)
            deleteOrg.mutate()
          }}
        />
      ) : null}
      {deleting === "account" ? (
        <TypeDeleteSheet
          title="Delete your account?"
          label="Delete account"
          detail="This can't be undone. You'll be signed out everywhere and will need to sign up again to book campaigns."
          onClose={() => setDeleting(null)}
          onConfirm={() => {
            setDeleting(null)
            deleteAccount.mutate()
          }}
        />
      ) : null}
      {sheet}
    </>
  )
}
