import { useQuery, useQueryClient } from "@tanstack/react-query"
import { Button, Card, CardHeader, Divided, EmptyState, InfoRow, Notice, Screen, Text, type as typeScale, useUi } from "@workspace/mobile-ui"
import { OpsApiError, personTarget } from "@workspace/ops-api-client"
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

  if (!person) {
    if (query.isPending) return <SkeletonDetailRecord actions={0} sections={[2, 3, 3]} />
    if (isSignInServiceDown(query.error)) return <SignInDown type={type} id={id} onRetry={() => void query.refetch()} />
    return (
      <Screen>
        {query.error instanceof OpsApiError && query.error.status === 404 ? (
          <EmptyState icon="user-x" title="We can't find this person" detail="They may have deleted their account." />
        ) : (
          <ApiErrorBanner message={formatOpsError(query.error, API_URL)} onRetry={() => void query.refetch()} />
        )}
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
          detail={`The same ${repeatSignup.matched === "email" ? "email address" : "phone number"} was on an account banned on ${formatDate(repeatSignup.bannedAt)}. It isn't proof: people share phones and numbers change hands.`}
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

/** Clerk is down, so there is no page to show. A ban still works, by user id. */
function SignInDown({ type, id, onRetry }: { type: PlatformUserType; id: string; onRetry: () => void }) {
  const client = useOpsClient()
  const [banning, setBanning] = useState(false)
  const [done, setDone] = useState(false)
  return (
    <Screen>
      <Notice tone="review" title="We can't show this person right now" detail={SIGN_IN_DOWN_HELP} />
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
          <Notice tone="good" icon="check" title="The ban is in place" detail="We couldn't sign them out yet, so open this page again later and choose Sign out everywhere." />
        </View>
      ) : null}
      <Button label="Try again" onPress={onRetry} />
      {done ? null : <Button kind="dangerSoft" label="Ban with the user id" onPress={() => setBanning(true)} />}
      {banning ? (
        <RestrictSheet
          target={personTarget(client, type, id, null)}
          kind="ban"
          before={{ restrictions: [] }}
          onClose={() => setBanning(false)}
          onDone={() => {
            setBanning(false)
            setDone(true)
          }}
        />
      ) : null}
    </Screen>
  )
}
