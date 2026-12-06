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

interface DriverConfirmationProps {
  name: string
  city: string
}

export const DriverConfirmation = ({ name, city }: DriverConfirmationProps) => (
  <EmailLayout preview="Your Admobi driver application is under review">
    <Hero headline="Driver application received" status={{ tone: "info", label: "Received" }} />

    <Section style={emailStyles.body}>
      <Text style={emailStyles.paragraph}>Hi {name},</Text>

      <Text style={emailStyles.paragraph}>
        Your application for the Admobi driver programme in <strong>{city}</strong>{" "}
        is in review. We will reach out in 3 to 7 working days with your status
        and the next onboarding steps.
      </Text>

      <Callout tone="note" title="In that follow-up">
        <BulletList
          items={[
            "Application outcome and any documents we still need",
            "Vehicle and insurance requirements for your city",
            "How earnings are calculated and paid",
            "A direct line to driver support",
          ]}
        />
      </Callout>

      <Text style={emailStyles.paragraph}>
        Keep this email for reference. If your contact details change before we
        reach you, reply here with the update.
      </Text>
    </Section>

    <Section style={emailStyles.cta}>
      <CTAButton href="https://admobihq.com/drivers">Driver programme details</CTAButton>
    </Section>
  </EmailLayout>
)
