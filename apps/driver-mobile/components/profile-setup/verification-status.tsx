import { useRouter } from "expo-router"
import { Button, Card, Journey, Notice, Text, type, useUi, type Tone } from "@workspace/mobile-ui"
import type { DriverProfileDto } from "@workspace/ops-contracts"

import { shortDate } from "@/lib/driver-payouts"
import { canEditProfile } from "@/lib/driver-profile"

export const VERIFICATION: Record<string, { label: string; tone: Tone }> = {
  draft: { label: "Not finished", tone: "review" },
  submitted: { label: "Being checked", tone: "review" },
  changes_requested: { label: "Action needed", tone: "bad" },
  rejected: { label: "Action needed", tone: "bad" },
  approved: { label: "Verified driver", tone: "good" },
}

/** Where the application stands and the one thing to do next. */
export function VerificationStatus({ profile }: { profile: DriverProfileDto }) {
  const ui = useUi()
  const router = useRouter()
  if (profile.status === "approved") {
    return (
      <Notice
        tone="good"
        icon="check-circle"
        title="You're verified"
        detail={profile.reviewed_at ? `Approved by the Admobi team on ${shortDate(profile.reviewed_at)}` : "Approved by the Admobi team"}
      />
    )
  }
  if (canEditProfile(profile)) {
    const sentBack = profile.status !== "draft"
    return (
      <Card>
        <Text style={type.section} accessibilityRole="header">
          {sentBack ? "Your application needs attention" : "Finish your application"}
        </Text>
        <Text style={{ ...type.body, color: ui.muted }}>
          {sentBack
            ? "Fix what the team asked for and send it again."
            : "Three short steps: about you, how you're paid, and a last check. Your payouts and routes open up once you're approved."}
        </Text>
        {sentBack && profile.rejection_reason ? (
          <Notice tone="bad" icon="alert-circle" title="From the Admobi team" detail={profile.rejection_reason} />
        ) : null}
        <Button label={sentBack ? "Fix and send again" : "Continue"} onPress={() => router.push("/profile-setup")} />
      </Card>
    )
  }
  return (
    <Card>
      <Text style={type.section} accessibilityRole="header">
        Your application is being checked
      </Text>
      <Text style={{ ...type.body, color: ui.muted }}>
        The Admobi team checks every application by hand. We&apos;ll send you a notification when it&apos;s done.
      </Text>
      <Journey
        labels
        steps={[
          { label: "Sent", state: "done" },
          { label: "Checking", state: "current", tone: "review" },
          { label: "Verified", state: "todo" },
        ]}
      />
      <Button
        kind="secondary"
        size="medium"
        label="Ask the team a question"
        onPress={() =>
          router.push({ pathname: "/settings/support/new", params: { category: "driver", subject: "Question about my application" } })
        }
      />
    </Card>
  )
}
