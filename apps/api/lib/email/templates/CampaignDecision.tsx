import * as React from "react"
import { Section, Text } from "react-email"

import {
  Callout,
  CTAButton,
  DetailsCard,
  EmailLayout,
  emailStyles,
  Hero,
  Timeline,
  type StatusTone,
} from "@workspace/email"

import { bookingQuestions, type BookingRef } from "@/lib/email/templates/BookingQuestions"

import { campaignUrl } from "@/lib/email/templates/CampaignSubmitted"

export type CampaignDecisionKind = "approved" | "rejected" | "changes_requested"

interface CampaignDecisionProps {
  name: string
  campaignName: string
  campaignId: number
  decision: CampaignDecisionKind
  /** Shown verbatim — this is the advertiser-visible review note ops wrote,
   * and paraphrasing it here would leave the email disagreeing with the app. */
  reason?: string | null
  /** A booking link, for a customer with no account to sign in to. */
  url?: string
  booking?: BookingRef
}

const COPY: Record<
  CampaignDecisionKind,
  {
    preview: string
    heading: string
    body: string
    reasonLabel: string
    cta: string
    status: { tone: StatusTone; label: string }
    calloutTone: "note" | "warning"
  }
> = {
  approved: {
    preview: "Your Admobi campaign was approved",
    heading: "Your campaign is approved",
    body: "Good news — your campaign has been approved and is booked for its flight window. You'll see it move to live in the app when the first day arrives.",
    reasonLabel: "Notes from the team",
    cta: "View campaign",
    status: { tone: "success", label: "Approved" },
    calloutTone: "note",
  },
  rejected: {
    preview: "Your Admobi campaign needs attention",
    heading: "Your campaign was not approved",
    body: "We've reviewed your campaign and can't approve it as submitted. See the reason below — you can edit and resubmit whenever you're ready.",
    reasonLabel: "Why it wasn't approved",
    cta: "Edit and resubmit",
    status: { tone: "danger", label: "Not approved" },
    calloutTone: "warning",
  },
  changes_requested: {
    preview: "Your Admobi campaign needs a few changes",
    heading: "A few changes are needed",
    body: "We've reviewed your campaign and need a few changes before we can approve it. See what to update below.",
    reasonLabel: "What needs to change",
    cta: "Edit and resubmit",
    status: { tone: "warning", label: "Changes needed" },
    calloutTone: "warning",
  },
}

export const CampaignDecision = ({
  name,
  campaignName,
  campaignId,
  decision,
  reason,
  url,
  booking,
}: CampaignDecisionProps) => {
  const copy = COPY[decision]

  return (
    <EmailLayout preview={copy.preview} questions={bookingQuestions(booking)}>
      <Hero headline={copy.heading} status={copy.status} />

      <Section style={emailStyles.body}>
        <Text style={emailStyles.paragraph}>Hi {name},</Text>
        <Text style={emailStyles.paragraph}>{copy.body}</Text>

        {decision === "approved" ? (
          <Timeline
            steps={[
              { label: "Approved", state: "done" },
              { label: "Booked for its flight window", state: "done" },
              { label: "Goes live on the first day", state: "upcoming" },
            ]}
          />
        ) : null}

        <DetailsCard rows={[{ label: "Campaign", value: campaignName }]} />

        {reason ? (
          <Callout tone={copy.calloutTone} title={copy.reasonLabel}>
            {reason}
          </Callout>
        ) : null}
      </Section>

      <Section style={{ padding: "0 24px 24px" }}>
        <CTAButton href={url ?? campaignUrl(campaignId)}>{url ? "View campaign" : copy.cta}</CTAButton>
      </Section>
    </EmailLayout>
  )
}
