import * as React from "react"
import { Section, Text } from "react-email"

import { CTAButton, EmailLayout, emailStyles, Hero } from "@workspace/email"

import { bookingQuestions, type BookingRef } from "@/lib/email/templates/BookingQuestions"

interface MoneyUpdateProps {
  title: string
  body: string
  cta?: { label: string; href: string }
  booking?: BookingRef
}

/** Generic money notice: refunds to advertisers, payout-detail changes to
 * drivers, and the body of ops finance alerts. */
export const MoneyUpdate = ({ title, body, cta, booking }: MoneyUpdateProps) => (
  <EmailLayout preview={title} questions={bookingQuestions(booking)}>
    <Hero headline={title} tone="ink" />

    <Section style={emailStyles.body}>
      <Text style={emailStyles.paragraph}>{body}</Text>
    </Section>

    {cta ? (
      <Section style={emailStyles.cta}>
        <CTAButton href={cta.href}>{cta.label}</CTAButton>
      </Section>
    ) : (
      <Section style={{ height: "16px" }} />
    )}
  </EmailLayout>
)
