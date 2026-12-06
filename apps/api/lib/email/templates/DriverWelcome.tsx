import * as React from "react"
import { Section, Text } from "react-email"

import {
  CTAButton,
  EMAIL_IMAGE_BASE,
  EmailLayout,
  emailStyles,
  PhotoHero,
  Timeline,
} from "@workspace/email"

interface DriverWelcomeProps {
  name: string
}

export const DriverWelcome = ({ name }: DriverWelcomeProps) => (
  <EmailLayout preview="Welcome to Admobi — finish your profile to start earning">
    <PhotoHero
      src={`${EMAIL_IMAGE_BASE}/hero-welcome.jpg`}
      alt="Nairobi skyline at dusk"
      headline="Welcome to Admobi"
    />

    <Section style={emailStyles.body}>
      <Text style={emailStyles.paragraph}>Hi {name},</Text>
      <Text style={emailStyles.paragraph}>
        Your driver account is ready. Here&apos;s what happens next.
      </Text>

      <Timeline
        steps={[
          { label: "Account created", state: "done" },
          { label: "Complete your profile and upload your documents", state: "current" },
          { label: "We verify your details", state: "upcoming" },
          { label: "Start earning on campaigns", state: "upcoming" },
        ]}
      />
    </Section>

    <Section style={emailStyles.cta}>
      <CTAButton href="https://driver.admobihq.com/settings/account">Complete your profile</CTAButton>
    </Section>
  </EmailLayout>
)
