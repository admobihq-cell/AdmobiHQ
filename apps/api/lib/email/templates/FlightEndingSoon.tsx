import * as React from "react"
import { Section, Text } from "react-email"

import { Callout, CTAButton, EmailLayout, emailStyles, Hero } from "@workspace/email"

import { runAgainUrl } from "@/lib/email/templates/CampaignSubmitted"

interface FlightEndingSoonProps {
  name: string
  campaignName: string
  campaignId: number
  endsOn: string
}

export const FlightEndingSoon = ({ name, campaignName, campaignId, endsOn }: FlightEndingSoonProps) => (
  <EmailLayout preview={`${campaignName} ends on ${endsOn}`}>
    <Hero headline="Your campaign ends soon" status={{ tone: "warning", label: "Ending soon" }} />

    <Section style={emailStyles.body}>
      <Text style={emailStyles.paragraph}>Hi {name},</Text>
      <Callout tone="warning" title="Last day">
        {campaignName} runs until {endsOn}.
      </Callout>
      <Text style={emailStyles.paragraph}>
        Want to keep going? Book your next dates before it ends.
      </Text>
    </Section>

    <Section style={emailStyles.cta}>
      <CTAButton href={runAgainUrl(campaignId)}>Run it again</CTAButton>
    </Section>
  </EmailLayout>
)
