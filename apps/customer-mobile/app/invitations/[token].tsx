import { useAuth, useUser } from "@clerk/expo"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { useLocalSearchParams, useRouter } from "expo-router"
import { useState, type ReactNode } from "react"
import { View } from "react-native"
import {
  Button,
  Card,
  Divided,
  InfoRow,
  LoadError,
  Notice,
  Pill,
  Screen,
  SkeletonInfoRows,
  StackHeader,
  Text,
  type,
  useUi,
} from "@workspace/mobile-ui"
import type { AdvertiserInvitationPreviewDto } from "@workspace/ops-contracts"

import { SkeletonInvitation } from "@/components/app/skeleton"
import { initialsOf } from "@/components/settings/user-avatar"
import { rememberInvitation } from "@/lib/auth/pending-invitation"
import { goToTab } from "@/lib/navigation"
import { useTokenGetter } from "@/lib/auth/use-token-getter"
import { acceptOrgInvitation, declineOrgInvitation, getOrgInvitationPreview } from "@/lib/org-client"

const count = (n: number | null | undefined, noun: string) => (n ? `${n} ${noun}${n === 1 ? "" : "s"}` : null)

/** What accepting would cost someone who already has their own organization. */
function costOf(p: AdvertiserInvitationPreviewDto): { tone: "review" | "bad"; title: string; detail: string } | null {
  if (p.conflict === "empty_solo_org") {
    return {
      tone: "review",
      title: `This replaces ${p.currentOrgName ?? "your own organization"}`,
      detail: "It was made for you when you signed up, and there's nothing in it.",
    }
  }
  if (p.conflict === "solo_org_with_content") {
    const lost = [count(p.campaignCount, "campaign"), count(p.supportCaseCount, "support request")].filter(Boolean).join(" and ")
    return {
      tone: "bad",
      title: `This deletes ${p.currentOrgName ?? "your own organization"}`,
      detail: `${lost ? `You'll lose access to ${lost}. ` : ""}It can't be undone, so contact support first if you need them.`,
    }
  }
  return null
}

/**
 * Same as the web's /invitations/[token]. Joining is never automatic: you see who invited you and
 * what it would cost, then choose. Opens signed out too, and signing in comes back here.
 */
export default function InvitationScreen() {
  const ui = useUi()
  const router = useRouter()
  const params = useLocalSearchParams<{ token: string }>()
  const token = typeof params.token === "string" ? params.token : ""
  const { isLoaded, isSignedIn, signOut } = useAuth()
  const { user } = useUser()
  const getToken = useTokenGetter()
  const queryClient = useQueryClient()
  const [declined, setDeclined] = useState(false)

  const home = () => (isSignedIn ? goToTab(router, "/(tabs)") : router.replace("/sign-in"))
  const preview = useQuery({
    queryKey: ["org-invitation-preview", token, isSignedIn],
    queryFn: () => getOrgInvitationPreview(getToken, token),
    enabled: isLoaded && Boolean(token),
    retry: false,
  })
  const accept = useMutation({
    mutationFn: (options?: { leaveSoleOrg?: boolean }) => acceptOrgInvitation(getToken, token, options),
    onSuccess: async () => {
      // Another organization's campaigns, wallet and media: nothing loaded so far still applies.
      queryClient.removeQueries({ type: "inactive" })
      await queryClient.invalidateQueries()
      goToTab(router, "/(tabs)")
    },
  })
  const decline = useMutation({
    mutationFn: () => declineOrgInvitation(getToken, token),
    onSuccess: () => setDeclined(true),
  })
  const busy = accept.isPending || decline.isPending
  const error = accept.error ?? decline.error

  const page = (content: ReactNode, footer?: ReactNode) => (
    <Screen header={<StackHeader title="" close onBack={home} />}>
      <View style={{ alignItems: "center", gap: 10, paddingTop: 36, paddingBottom: 12 }}>{content}</View>
      {error ? <LoadError message={error.message} /> : null}
      {footer}
    </Screen>
  )
  const heading = (title: string, detail?: string) => (
    <>
      <Text style={{ ...type.heading, textAlign: "center" }} accessibilityRole="header">
        {title}
      </Text>
      {detail ? <Text style={{ ...type.body, color: ui.muted, textAlign: "center" }}>{detail}</Text> : null}
    </>
  )

  if (!isLoaded || (preview.isPending && token)) {
    return page(
      <SkeletonInvitation />,
      <Card flush>
        <SkeletonInfoRows count={2} />
      </Card>,
    )
  }
  if (!preview.data) {
    return page(
      heading("This invitation isn't available", preview.error?.message ?? "It may have expired or been withdrawn."),
      <Button label="Go to Home" onPress={home} />,
    )
  }

  const p = preview.data
  if (declined) {
    return page(
      heading("Invitation declined", `Nothing about your account changed. Ask ${p.inviterName} for a new one if you change your mind.`),
      <Button label="Go to Home" onPress={home} />,
    )
  }

  const who = (
    <>
      <View
        style={{ width: 88, height: 88, borderRadius: 16, marginBottom: 8, backgroundColor: ui.ink, alignItems: "center", justifyContent: "center" }}
      >
        <Text style={{ ...type.title, color: ui.onInk }}>{initialsOf(p.orgName) || "A"}</Text>
      </View>
      {heading(`${p.inviterName} invited you to ${p.orgName}`, "Join the team to work on campaigns together.")}
    </>
  )
  const facts = (
    <Card flush>
      <Divided>
        {p.roleName ? <InfoRow label="Your role" value={<Pill label={p.roleName} />} /> : null}
        <InfoRow label="Invited as" value={p.email} />
        {isSignedIn ? <InfoRow label="Signed in as" value={user?.primaryEmailAddress?.emailAddress ?? "Your account"} /> : null}
      </Divided>
    </Card>
  )

  if (!isSignedIn) {
    return page(
      who,
      <>
        {facts}
        <Text style={{ ...type.meta, color: ui.muted }}>Continue with {p.email}. We check it before adding you to the team.</Text>
        <Button
          label="Continue"
          onPress={() => {
            rememberInvitation(token)
            router.push("/sign-in")
          }}
        />
      </>,
    )
  }

  if (p.emailMismatch) {
    return page(
      who,
      <>
        {facts}
        <Notice title="You're signed in with a different email" detail={`Sign in as ${p.email} to accept.`} />
        <Button
          label="Switch account"
          onPress={() => {
            // This screen stays open signed out, and offers to continue as the right person.
            void signOut()
          }}
        />
      </>,
    )
  }

  const declineButton = (
    <Button sends kind="text" label="Decline" disabled={busy} loading={decline.isPending} onPress={() => decline.mutate()} />
  )
  if (p.conflict === "has_organization") {
    return page(
      who,
      <>
        {facts}
        <Notice
          tone="review"
          title={`You already use ${p.currentOrgName ?? "another organization"}`}
          detail="Contact us and we'll sort out where this campaign should live. Nothing changes until then."
        />
      </>,
    )
  }

  if (p.conflict === "existing_team") {
    return page(
      who,
      <>
        {facts}
        <Notice
          tone="review"
          title={`You're already in ${p.currentOrgName ?? "another organization"}`}
          detail="Leave it from your profile first. If you own it, make someone else the owner."
        />
        <Button label="Open your profile" onPress={() => router.push("/settings/account")} />
        {declineButton}
      </>,
    )
  }

  const cost = costOf(p)
  return page(
    who,
    <>
      {facts}
      {cost ? <Notice {...cost} /> : null}
      <Button
        sends
        kind={cost?.tone === "bad" ? "danger" : "primary"}
        label={cost?.tone === "bad" ? "Delete mine and join" : "Accept and join"}
        disabled={busy}
        loading={accept.isPending}
        onPress={() => accept.mutate(cost ? { leaveSoleOrg: true } : undefined)}
      />
      {declineButton}
    </>,
  )
}
