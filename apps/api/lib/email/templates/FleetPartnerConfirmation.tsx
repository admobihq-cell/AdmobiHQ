import * as React from "react"
import { Link, Section, Text } from "react-email"

import {
  BulletList,
  Callout,
  CTAButton,
  EmailLayout,
  emailStyles,
  Hero,
} from "@workspace/email"

interface FleetPartnerConfirmationProps {
  name: string
  company: string
}

export const FleetPartnerConfirmation = ({
  name,
  company,
}: FleetPartnerConfirmationProps) => (
  <EmailLayout preview="Your fleet partnership application is with Admobi">
    <Hero headline="Partnership application received" status={{ tone: "info", label: "Received" }} />

    <Section style={emailStyles.body}>
      <Text style={emailStyles.paragraph}>Hi {name},</Text>

      <Text style={emailStyles.paragraph}>
        We have your application for <strong>{company}</strong>. Our partnerships
        team will review it and reach out in 3 to 7 working days to schedule a
        call.
      </Text>

      <Callout tone="note" title="On the call we will cover">
        <BulletList
          items={[
            "Revenue share and reporting structure",
            "Hardware installation and fleet integration",
            "Onboarding timeline for your operating cities",
            "Training and ongoing partner support",
          ]}
        />
      </Callout>

      <Text style={emailStyles.paragraph}>
        Questions before we call? Email{" "}
        <Link href="mailto:admobihq@gmail.com" style={emailStyles.link}>
          admobihq@gmail.com
        </Link>
        .
      </Text>
    </Section>

    <Section style={emailStyles.cta}>
      <CTAButton href="https://admobihq.com/partner-fleet">Fleet partnership overview</CTAButton>
    </Section>
  </EmailLayout>
)
