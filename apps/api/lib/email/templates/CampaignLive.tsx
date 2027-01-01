import * as React from "react"
import { Section, Text } from "react-email"

import {
  CTAButton,
  DetailsCard,
  EMAIL_IMAGE_BASE,
  EmailLayout,
  emailStyles,
  PhotoHero,
} from "@workspace/email"

import { bookingQuestions, type BookingRef } from "@/lib/email/templates/BookingQuestions"
import { campaignUrl } from "@/lib/email/templates/CampaignSubmitted"

interface CampaignLiveProps {
  name: string
  campaignName: string
  campaignId: number
  /** False when the message goes out a day or two after the first day. */
  startsToday: boolean
  areas: string
  dates: string
  days: number
  /** Null when plays aren't booked for this format. */
  playsBooked: number | null
  /** A booking link, for a customer with no account to sign in to. */
  url?: string
  booking?: BookingRef
}

export const CampaignLive = ({ name, campaignName, campaignId, startsToday, areas, dates, days, playsBooked, url, booking }: CampaignLiveProps) => {
  const headline = startsToday ? "Your campaign starts today" : "Your campaign is live"
  return (
    <EmailLayout preview={`${headline}: ${campaignName}`} questions={bookingQuestions(booking)}>
      <PhotoHero src={`${EMAIL_IMAGE_BASE}/hero-live.jpg`} alt="Nairobi skyline at dusk" headline={headline} />

      <Section style={emailStyles.body}>
        <Text style={emailStyles.paragraph}>Hi {name},</Text>
        <Text style={emailStyles.paragraph}>Here is what you booked.</Text>

        <DetailsCard
          rows={[
            { label: "Campaign", value: campaignName },
            ...(areas ? [{ label: "Areas", value: areas }] : []),
            { label: "Dates", value: dates },
            { label: "Days", value: String(days) },
            ...(playsBooked === null ? [] : [{ label: "Plays booked", value: playsBooked.toLocaleString("en-KE") }]),
          ]}
        />
      </Section>

      <Section style={emailStyles.cta}>
        <CTAButton href={url ?? campaignUrl(campaignId)}>View campaign</CTAButton>
      </Section>
    </EmailLayout>
  )
}
