import { useQuery, useQueryClient } from "@tanstack/react-query"
import { Button, Card, CardHeader, Divided, EmptyState, InfoRow, Notice, Screen, Text, type as typeScale, useUi } from "@workspace/mobile-ui"
import { deletedPersonTarget, OpsApiError, personTarget } from "@workspace/ops-api-client"
import { formatDate, formatDateTime, orgConfirmName, type AccountPersonDto, type PlatformUserType } from "@workspace/ops-contracts"
import { isSignInServiceDown, SIGN_IN_DOWN_HELP } from "@workspace/ops-contracts/account-control-ui"
import { useLocalSearchParams, useRouter } from "expo-router"
import { useState } from "react"
import { View } from "react-native"

import { AccountControls, StaffHistory, StaffNotes } from "@/components/access/account-controls"
import { RestrictSheet } from "@/components/access/restrict-sheet"
import { Avatar, initialsOf } from "@/components/app/header-actions"
import { SkeletonDetailRecord } from "@/components/app/skeleton"
import { StatusChip } from "@/components/app/status-chip"
import { ApiErrorBanner } from "@/components/ui/api-error-banner"
import { formatOpsError } from "@/lib/format-error"
import { API_URL, useOpsClient } from "@/lib/ops-client"
import { usePageHeader } from "@/lib/page-header"
import { sentence } from "@/lib/sentence"
import { userStatus } from "@/lib/user-status"

/** One advertiser or driver, and what admins can do about their account. The same page as on ops web. */
export default function PersonScreen() {
  const params = useLocalSearchParams<{ type: string; id: string }>()
  const type: PlatformUserType = params.type === "drivers" ? "drivers" : "customers"
  const id = params.id
  usePageHeader(type === "drivers" ? "Driver account" : "Advertiser account")
  const ui = useUi()
  const client = useOpsClient()
  const router = useRouter()
  const queryClient = useQueryClient()
  const query = useQuery({
    queryKey: ["ops-users", "person", type, id],
    queryFn: () => client.users.get(type, id),
    enabled: !!id,
    // Private reasons aren't kept on the phone.
    gcTime: 0,
  })
  const person = query.data
  const refresh = () => Promise.all(["ops-users", "ops-finance"].map((key) => queryClient.invalidateQueries({ queryKey: [key] })))

  // Once shown, these stay through the reads that happen by themselves (coming back to the app), which clear the error for a
  // moment: someone may be typing a ban. Only Try again leaves the first.
  const [down, setDown] = useState(false)
  const [missing, setMissing] = useState(false)
  // A page that is already loaded stays when a later read fails.
  if (!down && !person && isSignInServiceDown(query.error)) setDown(true)
  const isMissing = query.error instanceof OpsApiError && query.error.status === 404
  if (!missing && isMissing) setMissing(true)

  if (down) {
    const retry = async () => {
      const { error } = await query.refetch()
      if (!isSignInServiceDown(error)) setDown(false)
    }
    return <SignInDown type={type} id={id} onRetry={retry} />
  }
  if (!person) {
    if (missing) return <DeletedPerson type={type} id={id} />
    if (query.isPending) return <SkeletonDetailRecord actions={0} sections={[2, 3, 3]} />
    return (
      <Screen>
        <ApiErrorBanner message={formatOpsError(query.error, API_URL)} onRetry={() => void query.refetch()} />
      </Screen>
    )
  }

  const { user, org, driver } = person
  const target = personTarget(client, type, id, user.name)
  const status = userStatus(user)
  return (
    <Screen refreshing={query.isRefetching} onRefresh={() => void query.refetch()}>
      <View style={{ flexDirection: "row", alignItems: "center", gap: 12 }}>
        <Avatar initials={initialsOf(user.name)} size={48} soft />
        <View style={{ flex: 1, minWidth: 0, gap: 6 }}>
          <Text style={typeScale.section} accessibilityRole="header">
            {user.name}
          </Text>
          <View style={{ flexDirection: "row" }}>
            <StatusChip label={status.label} variant={status.variant} />
          </View>
        </View>
      </View>

      <AccountControls key={id} target={target} page={person} refresh={refresh} warning={<Hints person={person} />} />

      <Card flush>
        <CardHeader title="Details" />
        <Divided>
          <InfoRow label="Email" value={user.email ?? "Not given"} />
          <InfoRow label="Phone" value={user.phone ?? "Not given"} />
          {user.company ? <InfoRow label="Company" value={user.company} /> : null}
          <InfoRow label="Joined" value={formatDateTime(user.createdAt)} />
          {org ? <InfoRow label="Organization" value={orgConfirmName(org)} onPress={() => router.push(`/(ops)/advertiser-orgs/${org.id}` as never)} /> : null}
          {org ? <InfoRow label="Role" value={org.isOwner ? "Owner" : (org.roleName ?? "Member")} /> : null}
          {driver ? <InfoRow label="Application" value={sentence(driver.status)} onPress={() => router.push(`/(ops)/driver-applications/${driver.profileId}` as never)} /> : null}
          {driver ? <InfoRow label="City" value={driver.city ? sentence(driver.city) : "Not given"} /> : null}
          <InfoRow
            label="User id"
            value={
              <Text selectable style={{ ...typeScale.meta, color: ui.muted }}>
                {id}
              </Text>
            }
          />
        </Divided>
      </Card>

      <StaffNotes key={`notes-${id}`} target={target} page={person} refresh={refresh} />
      <StaffHistory page={person} />
    </Screen>
  )
}

/** Things to know before blocking someone. They're for staff to weigh; nothing acts on them. */
function Hints({ person }: { person: AccountPersonDto }) {
  const router = useRouter()
  const { org, repeatSignup, otherAccount, isStaffEmail } = person
  const banned = repeatSignup?.account
  return (
    <>
      {org?.soleOwner ? (
        <Notice
          tone="review"
          title={`They are the only owner of ${orgConfirmName(org)}`}
          detail="If you block them, nobody can run it. Move ownership first."
          onPress={() => router.push(`/(ops)/advertiser-orgs/${org.id}?move=owner` as never)}
        />
      ) : null}
      {repeatSignup ? (
        <Notice
          tone="review"
          title="This may be someone signing up again"
          detail={`The same ${repeatSignup.matched === "email" ? "email address" : "phone number"} was on an account banned on ${formatDate(repeatSignup.bannedAt)}. It isn't proof: people share phones and numbers change hands.${banned ? " Open the banned account." : ""}`}
          onPress={banned ? () => router.push(`/(ops)/users/${banned.type}/${encodeURIComponent(banned.id)}` as never) : undefined}
        />
      ) : null}
      {otherAccount ? (
        <Notice
          tone="neutral"
          icon="users"
          title={`The same email has ${otherAccount.type === "drivers" ? "a driver" : "an advertiser"} account too`}
          detail="What you do here doesn't touch it. Open that account."
          onPress={() => router.push(`/(ops)/users/${otherAccount.type}/${otherAccount.id}` as never)}
        />
      ) : null}
      {isStaffEmail ? <Notice tone="review" title="This is an Admobi email address, so it may be a colleague." /> : null}
    </>
  )
}

/** They deleted their account. A ban or hold can outlive it, so what still stands is shown, and nothing else about them. */
function DeletedPerson({ type, id }: { type: PlatformUserType; id: string }) {
  const client = useOpsClient()
  const query = useQuery({
    queryKey: ["ops-users", "standing", type, id],
    queryFn: () => client.users.restrictions(type, id),
    // Private reasons aren't kept on the phone.
    gcTime: 0,
  })
  // Stays after the last one is lifted, to say that it worked.
  const [found, setFound] = useState(false)
  if (!found && query.data?.length) setFound(true)

  if (query.isPending && !found) return <SkeletonDetailRecord actions={0} sections={[2]} />
  return (
    <Screen>
      {found ? (
        <>
          <Notice tone="neutral" icon="user-x" title="This person deleted their account" detail="Only what still stands against them is kept." />
          <AccountControls target={deletedPersonTarget(client, type, id)} page={{ restrictions: query.data ?? [], notes: [], timeline: [] }} refresh={() => query.refetch()} />
        </>
      ) : query.error ? (
        <ApiErrorBanner message={formatOpsError(query.error, API_URL)} onRetry={() => void query.refetch()} />
      ) : (
        <EmptyState icon="user-x" title="We can't find this person" detail="They may have deleted their account." />
      )}
    </Screen>
  )
}

/** Clerk is down, so there is no page to show. A ban still works, by user id. */
function SignInDown({ type, id, onRetry }: { type: PlatformUserType; id: string; onRetry: () => Promise<unknown> }) {
  const client = useOpsClient()
  const [banning, setBanning] = useState(false)
  const [done, setDone] = useState<string | null>(null)
  const [trying, setTrying] = useState(false)
  return (
    <Screen>
      <Notice tone="review" title="We can't show this person right now" detail={done ? undefined : SIGN_IN_DOWN_HELP} />
      <Card flush>
        <InfoRow
          label="User id"
          value={
            <Text selectable style={typeScale.meta}>
              {id}
            </Text>
          }
        />
      </Card>
      {done ? (
        <View accessibilityLiveRegion="polite">
          <Notice tone="good" icon="check" title="The ban is in place" detail={done} />
        </View>
      ) : null}
      <Button
        label="Try again"
        loading={trying}
        onPress={() => {
          setTrying(true)
          void onRetry().finally(() => setTrying(false))
        }}
      />
      {done ? null : <Button kind="dangerSoft" label="Ban with the user id" onPress={() => setBanning(true)} />}
      {banning ? (
        <RestrictSheet
          target={personTarget(client, type, id, null)}
          kind="ban"
          before={{ restrictions: [] }}
          onClose={() => setBanning(false)}
          onDone={(result) => {
            setBanning(false)
            setDone(result?.signedOut ? "They are signed out everywhere." : "They may still be signed in somewhere, so open this page again later and choose Sign out everywhere.")
          }}
        />
      ) : null}
    </Screen>
  )
}
