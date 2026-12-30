import * as React from "react"
import { Section, Text } from "react-email"

import { CTAButton, DetailsCard, EmailLayout, emailStyles, Hero } from "@workspace/email"

import { bookingQuestions, type BookingRef } from "@/lib/email/templates/BookingQuestions"

interface BookingInviteProps {
  name: string
  company: string
  campaignName: string
  areas: string
  dates: string
  amount: string
  heldUntil: string
  url: string
  booking: BookingRef
}

/** Sent when ops books a campaign for someone who called or emailed: pay and add artwork, no login. */
export const BookingInvite = ({ name, company, campaignName, areas, dates, amount, heldUntil, url, booking }: BookingInviteProps) => (
  <EmailLayout preview={`Your Admobi booking is held until ${heldUntil}`} questions={bookingQuestions(booking)}>
    <Hero headline="Your campaign is ready to book" status={{ tone: "info", label: `Held until ${heldUntil}` }} />
    <Section style={emailStyles.body}>
      <Text style={emailStyles.paragraph}>Hi {name},</Text>
      <Text style={emailStyles.paragraph}>
        Here is the campaign we set up for {company}. We&apos;re keeping its space until {heldUntil}. Pay and add your
        artwork on the page below. You don&apos;t need an account.
      </Text>
      <DetailsCard
        rows={[
          { label: "Campaign", value: campaignName },
          { label: "Campaign ID", value: String(booking.id) },
          { label: "Areas", value: areas },
          { label: "Dates", value: dates },
          { label: "Total", value: amount },
        ]}
      />
      <Text style={emailStyles.paragraph}>
        If you didn&apos;t ask us for this, you can ignore this email. Nothing is charged unless you pay.
      </Text>
    </Section>
    <Section style={emailStyles.cta}>
      <CTAButton href={url}>View and pay</CTAButton>
    </Section>
  </EmailLayout>
)
