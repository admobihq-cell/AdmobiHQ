import * as React from "react"
import { Section, Text } from "react-email"

import { CTAButton, DetailsCard, EmailLayout, emailStyles, Hero } from "@workspace/email"

import { bookingQuestions, type BookingRef } from "@/lib/email/templates/BookingQuestions"
import { campaignReportUrl, runAgainUrl } from "@/lib/email/templates/CampaignSubmitted"

interface CampaignWrapUpProps {
  name: string
  campaignName: string
  campaignId: number
  areas: string
  dates: string
  /** Null when plays aren't booked for this format. */
  playsBooked: number | null
  /** Null until delivery is measured. */
  playsDelivered: number | null
  /** Only for someone who may see money. */
  spent?: string
  artwork?: string
  /** The report is attached as a PDF. */
  attached?: boolean
  /** A booking link, for a customer with no account to sign in to. */
  url?: string
  booking?: BookingRef
}

const count = (n: number) => n.toLocaleString("en-KE")

export const CampaignWrapUp = (props: CampaignWrapUpProps) => {
  const { name, campaignName, campaignId, areas, dates, playsBooked, playsDelivered, spent, artwork, attached, url, booking } = props
  return (
    <EmailLayout preview={`${campaignName} has finished`} questions={bookingQuestions(booking)}>
      <Hero headline="Your campaign has finished" status={{ tone: "success", label: "Finished" }} />

      <Section style={emailStyles.body}>
        <Text style={emailStyles.paragraph}>Hi {name},</Text>
        <Text style={emailStyles.paragraph}>
          {campaignName} has finished its run. Thank you for advertising with us.
          {attached ? " The full report is attached as a PDF." : ""}
        </Text>

        <DetailsCard
          rows={[
            { label: "Dates", value: dates },
            ...(areas ? [{ label: "Areas", value: areas }] : []),
            ...(playsBooked === null ? [] : [{ label: "Plays booked", value: count(playsBooked) }]),
            { label: "Plays delivered", value: playsDelivered === null ? "Delivery isn't measured yet" : count(playsDelivered) },
            ...(spent ? [{ label: "Spent", value: spent }] : []),
            ...(artwork ? [{ label: "Artwork", value: artwork }] : []),
          ]}
        />
      </Section>

      <Section style={emailStyles.cta}>
        {url ? (
          <CTAButton href={url}>View your booking</CTAButton>
        ) : (
          <>
            <CTAButton href={campaignReportUrl(campaignId)}>View full report</CTAButton>
            <CTAButton href={runAgainUrl(campaignId)} variant="secondary">
              Run it again
            </CTAButton>
          </>
        )}
      </Section>
    </EmailLayout>
  )
}
