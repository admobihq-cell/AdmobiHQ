import * as React from "react"
import { Section, Text } from "react-email"

import { BulletList, CTAButton, EmailLayout, emailStyles, Hero } from "@workspace/email"

interface MediaKitDeliveryProps {
  name: string
}

/** Sent to a media kit request, with the creative spec PDF attached. */
export const MediaKitDelivery = ({ name }: MediaKitDeliveryProps) => (
  <EmailLayout preview="Your Admobi media kit: creative specs attached">
    <Hero headline="Your media kit is here" status={{ tone: "info", label: "PDF attached" }} />

    <Section style={emailStyles.body}>
      <Text style={emailStyles.paragraph}>Hi {name},</Text>

      <Text style={emailStyles.paragraph}>
        Thanks for your interest in Admobi. The attached PDF has everything your designers need to
        make artwork for our screens:
      </Text>

      <BulletList
        items={[
          "Panel sizes and aspect ratios for taxi-top LED and delivery bike boxes",
          "Accepted file types and size limits",
          "Colour, video and legibility guidance for LED screens",
        ]}
      />

      <Text style={emailStyles.paragraph}>
        When you are ready, tell us about your campaign and we will put together options for you.
      </Text>

      <CTAButton href="https://admobihq.com/start-campaign">Plan a campaign</CTAButton>
    </Section>
  </EmailLayout>
)
