import * as React from "react"
import { Section, Text } from "react-email"

import { CTAButton, EmailLayout, emailStyles, PhotoHero, Timeline } from "@workspace/email"

import { newCampaignUrl } from "@/lib/email/templates/CampaignSubmitted"

interface AdvertiserWelcomeProps {
  name: string
}

/** Photo is omitted until hero-welcome.jpg exists at EMAIL_IMAGE_BASE; PhotoHero
 * falls back to the plain Hero without a src. */
export const AdvertiserWelcome = ({ name }: AdvertiserWelcomeProps) => (
  <EmailLayout preview="Welcome to Admobi — here's how to launch your first campaign">
    <PhotoHero alt="A taxi carrying an Admobi roof screen" headline="Welcome to Admobi" />

    <Section style={emailStyles.body}>
      <Text style={emailStyles.paragraph}>Hi {name},</Text>
      <Text style={emailStyles.paragraph}>
        Your account is ready. Here&apos;s how a campaign goes from idea to the road.
      </Text>

      <Timeline
        steps={[
          { label: "Account created", state: "done" },
          { label: "Build your campaign: pick areas, dates and creative", state: "current" },
          { label: "We review it and book your flight", state: "upcoming" },
          { label: "Your ads go live on taxi tops", state: "upcoming" },
        ]}
      />
    </Section>

    <Section style={emailStyles.cta}>
      <CTAButton href={newCampaignUrl()}>Start a campaign</CTAButton>
    </Section>
  </EmailLayout>
)
