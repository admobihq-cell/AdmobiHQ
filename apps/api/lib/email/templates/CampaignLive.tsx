import * as React from "react"
import { Section, Text } from "react-email"

import {
  CTAButton,
  DetailsCard,
  EMAIL_IMAGE_BASE,
  EmailLayout,
  emailStyles,
  PhotoHero,
} from "@workspace/email"

import { campaignUrl } from "@/lib/email/templates/CampaignSubmitted"

interface CampaignLiveProps {
  name: string
  campaignName: string
  campaignId: number
  taxis: number
  days: number
}

export const CampaignLive = ({ name, campaignName, campaignId, taxis, days }: CampaignLiveProps) => (
  <EmailLayout preview={`${campaignName} is live on Admobi`}>
    <PhotoHero
      src={`${EMAIL_IMAGE_BASE}/hero-live.jpg`}
      alt="Nairobi skyline at dusk"
      headline="Your campaign is live"
    />

    <Section style={emailStyles.body}>
      <Text style={emailStyles.paragraph}>Hi {name},</Text>
      <Text style={emailStyles.paragraph}>
        Your ads are on the road. You can follow delivery from the app as it happens.
      </Text>

      <DetailsCard
        rows={[
          { label: "Campaign", value: campaignName },
          { label: "Taxis", value: String(taxis) },
          { label: "Days", value: String(days) },
        ]}
      />
    </Section>

    <Section style={emailStyles.cta}>
      <CTAButton href={campaignUrl(campaignId)}>Track your campaign</CTAButton>
    </Section>
  </EmailLayout>
)
