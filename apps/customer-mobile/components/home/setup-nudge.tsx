import { useUser } from "@clerk/expo"
import { useRouter } from "expo-router"
import { View } from "react-native"
import { Button, Card, Text, type, useUi } from "@workspace/mobile-ui"
import { orgCan, type AdvertiserOrgDto } from "@workspace/ops-contracts"

import { useStored } from "@/lib/use-stored"

const listed = (words: string[]) => (words.length < 2 ? words.join("") : `${words.slice(0, -1).join(", ")} and ${words.at(-1)}`)

/** Asks once to name the workspace, then once to finish the profile. Same conditions as the web's two prompts. */
export function SetupNudge({ org }: { org: AdvertiserOrgDto | null }) {
  const ui = useUi()
  const router = useRouter()
  const { user } = useUser()
  const [orgAsked, setOrgAsked] = useStored(user ? `admobi.nudge.org-name.${user.id}` : null)
  const [profileAsked, setProfileAsked] = useStored(user ? `admobi.nudge.profile.${user.id}` : null)
  // Still reading what was answered before.
  if (!user || !org || orgAsked === undefined || profileAsked === undefined) return null

  const startingName = user.firstName ? `${user.firstName}'s Organization` : "My Organization"
  const missing = [
    user.firstName ? null : "first name",
    user.lastName ? null : "last name",
    user.username ? null : "username",
  ].filter((field): field is string => field !== null)

  const ask =
    !orgAsked && org.name === startingName && org.memberCount === 1 && orgCan(org, "org:manage")
      ? {
          title: "Name your workspace",
          detail: `We called it "${org.name}" to get you started. Use your company's name so people know it's you.`,
          action: "Rename",
          done: () => setOrgAsked("1"),
          open: () => router.push("/settings/team"),
        }
      : !profileAsked && missing.length > 0
        ? {
            title: "Finish your profile",
            detail: `Add your ${listed(missing)} so your team and ours know who they're working with.`,
            action: "Add details",
            done: () => setProfileAsked("1"),
            open: () => router.push("/settings/account"),
          }
        : null
  if (!ask) return null

  return (
    <Card>
      <Text style={type.card} accessibilityRole="header">
        {ask.title}
      </Text>
      <Text style={{ ...type.body, color: ui.muted }}>{ask.detail}</Text>
      <View style={{ flexDirection: "row", gap: 8 }}>
        <Button kind="secondary" size="medium" label="Not now" style={{ flex: 1 }} onPress={ask.done} />
        <Button
          size="medium"
          label={ask.action}
          style={{ flex: 1 }}
          onPress={() => {
            ask.done()
            ask.open()
          }}
        />
      </View>
    </Card>
  )
}
