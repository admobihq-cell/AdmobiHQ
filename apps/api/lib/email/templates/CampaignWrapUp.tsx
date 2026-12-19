import * as React from "react"
import { Section, Text } from "react-email"

import { CTAButton, DetailsCard, EmailLayout, emailStyles, Hero } from "@workspace/email"

import { campaignUrl, newCampaignUrl } from "@/lib/email/templates/CampaignSubmitted"

interface CampaignWrapUpProps {
  name: string
  campaignName: string
  campaignId: number
  stats: { impressions: string; days: number; taxis: number; topArea: string }
}

export const CampaignWrapUp = ({ name, campaignName, campaignId, stats }: CampaignWrapUpProps) => (
  <EmailLayout preview={`${campaignName} has finished — here's how it did`}>
    <Hero headline="Your campaign is complete" status={{ tone: "success", label: "Completed" }} />

    <Section style={emailStyles.body}>
      <Text style={emailStyles.paragraph}>Hi {name},</Text>
      <Text style={emailStyles.paragraph}>
        {campaignName} has finished its run. Here are the results.
      </Text>

      <DetailsCard
        rows={[
          { label: "Impressions", value: stats.impressions },
          { label: "Days on the road", value: String(stats.days) },
          { label: "Taxis", value: String(stats.taxis) },
          { label: "Top area", value: stats.topArea },
        ]}
      />
    </Section>

    <Section style={emailStyles.cta}>
      <CTAButton href={campaignUrl(campaignId)}>View full report</CTAButton>
      <CTAButton href={newCampaignUrl()} variant="secondary">
        Run it again
      </CTAButton>
    </Section>
  </EmailLayout>
)
