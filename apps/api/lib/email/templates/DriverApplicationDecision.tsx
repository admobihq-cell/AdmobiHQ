import * as React from "react"
import { Section, Text } from "react-email"

import {
  Callout,
  CTAButton,
  EmailLayout,
  emailStyles,
  Hero,
  type StatusTone,
} from "@workspace/email"

export type DriverApplicationDecisionKind =
  | "approved"
  | "rejected"
  | "changes_requested"

interface DriverApplicationDecisionProps {
  name: string
  decision: DriverApplicationDecisionKind
  reason?: string | null
}

const COPY: Record<
  DriverApplicationDecisionKind,
  {
    preview: string
    heading: string
    body: string
    reasonLabel: string
    status: { tone: StatusTone; label: string }
    calloutTone: "note" | "warning"
  }
> = {
  approved: {
    preview: "Your Admobi driver application was approved",
    heading: "You're verified",
    body: "Good news — your driver application has been approved. You now have full access to routes, deliveries, and payouts in the app.",
    reasonLabel: "Notes",
    status: { tone: "success", label: "Approved" },
    calloutTone: "note",
  },
  rejected: {
    preview: "Your Admobi driver application needs attention",
    heading: "Your application was not approved",
    body: "We've reviewed your application and can't approve it as submitted. See the reason below.",
    reasonLabel: "Why it was rejected",
    status: { tone: "danger", label: "Not approved" },
    calloutTone: "warning",
  },
  changes_requested: {
    preview: "Your Admobi driver application needs a few changes",
    heading: "A few changes are needed",
    body: "We've reviewed your application and need a few changes before we can approve it. See what to update below.",
    reasonLabel: "What needs to change",
    status: { tone: "warning", label: "Changes needed" },
    calloutTone: "warning",
  },
}

export const DriverApplicationDecision = ({
  name,
  decision,
  reason,
}: DriverApplicationDecisionProps) => {
  const copy = COPY[decision]

  return (
    <EmailLayout preview={copy.preview}>
      <Hero headline={copy.heading} status={copy.status} />

      <Section style={emailStyles.body}>
        <Text style={emailStyles.paragraph}>Hi {name},</Text>
        <Text style={emailStyles.paragraph}>{copy.body}</Text>

        {reason ? (
          <Callout tone={copy.calloutTone} title={copy.reasonLabel}>
            {reason}
          </Callout>
        ) : null}
      </Section>

      <Section style={emailStyles.cta}>
        <CTAButton href="https://driver.admobihq.com/settings/account">
          {decision === "approved" ? "Open the app" : "Update your application"}
        </CTAButton>
      </Section>
    </EmailLayout>
  )
}
