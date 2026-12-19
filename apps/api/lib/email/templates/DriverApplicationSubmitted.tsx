import * as React from "react"
import { Section, Text } from "react-email"

import { CTAButton, EmailLayout, emailStyles, Hero } from "@workspace/email"

interface DriverApplicationSubmittedProps {
  name: string
}

export const DriverApplicationSubmitted = ({ name }: DriverApplicationSubmittedProps) => (
  <EmailLayout preview="Your Admobi driver application is under review">
    <Hero headline="We got your application" status={{ tone: "info", label: "Under review" }} />

    <Section style={emailStyles.body}>
      <Text style={emailStyles.paragraph}>Hi {name},</Text>

      <Text style={emailStyles.paragraph}>
        Thanks for completing your driver profile. Our team is reviewing your
        details and documents now — this usually takes a day or two. We&apos;ll
        email you as soon as there&apos;s an update.
      </Text>

      <Text style={emailStyles.paragraph}>
        No action is needed from you right now — we&apos;ll reach out if we need
        anything else.
      </Text>
    </Section>

    <Section style={emailStyles.cta}>
      <CTAButton href="https://driver.admobihq.com/settings/account">View application status</CTAButton>
    </Section>
  </EmailLayout>
)
