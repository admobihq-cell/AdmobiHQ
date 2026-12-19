import * as React from "react"
import { Section, Text } from "react-email"

import { Callout, CTAButton, EmailLayout, emailStyles, Hero } from "@workspace/email"

import { newCampaignUrl } from "@/lib/email/templates/CampaignSubmitted"

interface FlightEndingSoonProps {
  name: string
  campaignName: string
  campaignId: number
  endsOn: string
}

export const FlightEndingSoon = ({ name, campaignName, endsOn }: FlightEndingSoonProps) => (
  <EmailLayout preview={`${campaignName} ends on ${endsOn}`}>
    <Hero headline="Your campaign ends soon" status={{ tone: "warning", label: "Ending soon" }} />

    <Section style={emailStyles.body}>
      <Text style={emailStyles.paragraph}>Hi {name},</Text>
      <Callout tone="warning" title="Last day">
        {campaignName} runs until {endsOn}. After that your ads come off the road.
      </Callout>
      <Text style={emailStyles.paragraph}>
        Want to keep going? Start a new flight now so there&apos;s no gap in delivery.
      </Text>
    </Section>

    <Section style={emailStyles.cta}>
      <CTAButton href={newCampaignUrl()}>Run it again</CTAButton>
    </Section>
  </EmailLayout>
)
