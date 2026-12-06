import * as React from "react"
import { Section, Text } from "react-email"

import { CTAButton, EmailLayout, emailStyles, Hero } from "@workspace/email"

interface CampaignFeedbackProps {
  name: string
  campaignName: string
  feedbackUrl: string
}

export const CampaignFeedback = ({ name, campaignName, feedbackUrl }: CampaignFeedbackProps) => (
  <EmailLayout preview={`How did ${campaignName} go?`}>
    <Hero headline="How did it go?" tone="ink" />

    <Section style={emailStyles.body}>
      <Text style={emailStyles.paragraph}>Hi {name},</Text>
      <Text style={emailStyles.paragraph}>
        {campaignName} has wrapped up. Two minutes of your feedback helps us make the next one better.
      </Text>
    </Section>

    <Section style={emailStyles.cta}>
      <CTAButton href={feedbackUrl}>Share your feedback</CTAButton>
    </Section>
  </EmailLayout>
)
