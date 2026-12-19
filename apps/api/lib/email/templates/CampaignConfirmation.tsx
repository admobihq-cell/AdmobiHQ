import * as React from "react"
import { Section, Text } from "react-email"

import {
  BulletList,
  Callout,
  CTAButton,
  EmailLayout,
  emailStyles,
  Hero,
} from "@workspace/email"

interface CampaignConfirmationProps {
  name: string
  company: string
}

export const CampaignConfirmation = ({ name, company }: CampaignConfirmationProps) => (
  <EmailLayout preview="Your campaign brief is with the Admobi team">
    <Hero headline="Campaign brief received" status={{ tone: "info", label: "Received" }} />

    <Section style={emailStyles.body}>
      <Text style={emailStyles.paragraph}>Hi {name},</Text>

      <Text style={emailStyles.paragraph}>
        We have your brief for <strong>{company}</strong>. A member of the Admobi
        team will reach out in 3 to 7 working days with availability, pricing, and
        a proposed flight plan.
      </Text>

      <Callout tone="note" title="What we will cover">
        <BulletList
          items={[
            "Corridor and city coverage for your dates",
            "Creative format options and lead times",
            "Budget-aligned pricing with delivery reporting",
            "Terms suited to short tests or longer flights",
          ]}
        />
      </Callout>

      <Text style={emailStyles.paragraph}>
        If anything in your brief has changed, reply to this email and we will
        update the file before we call.
      </Text>
    </Section>

    <Section style={emailStyles.cta}>
      <CTAButton href="https://admobihq.com/start-campaign">Review campaign options</CTAButton>
    </Section>
  </EmailLayout>
)
