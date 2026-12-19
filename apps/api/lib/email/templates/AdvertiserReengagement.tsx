import * as React from "react"
import { Section, Text } from "react-email"

import { Callout, CTAButton, EmailLayout, emailStyles, Hero } from "@workspace/email"

import { newCampaignUrl } from "@/lib/email/templates/CampaignSubmitted"

interface AdvertiserReengagementProps {
  name: string
  lastCampaignName?: string
}

export const AdvertiserReengagement = ({ name, lastCampaignName }: AdvertiserReengagementProps) => (
  <EmailLayout preview="Ready for your next campaign?">
    <Hero headline="Ready for your next campaign?" tone="ink" />

    <Section style={emailStyles.body}>
      <Text style={emailStyles.paragraph}>Hi {name},</Text>
      <Text style={emailStyles.paragraph}>
        {lastCampaignName
          ? `It's been a while since ${lastCampaignName}. Your account is ready whenever you want to run another.`
          : "Your account is ready whenever you want to run your first campaign."}
      </Text>
      <Callout tone="note" title="Need a hand?">
        Reply to this email and our team will help you plan areas, dates and creative.
      </Callout>
    </Section>

    <Section style={emailStyles.cta}>
      <CTAButton href={newCampaignUrl()}>Start a campaign</CTAButton>
    </Section>
  </EmailLayout>
)
