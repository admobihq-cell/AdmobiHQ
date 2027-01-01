import * as React from "react"
import { Section, Text } from "react-email"

import { CTAButton, DetailsCard, EmailLayout, emailStyles, Hero } from "@workspace/email"

import { bookingQuestions, type BookingRef } from "@/lib/email/templates/BookingQuestions"

interface CampaignSubmittedProps {
  name: string
  campaignName: string
  /** A booking link, for a customer with no account to sign in to. */
  url?: string
  booking?: BookingRef
}

/** Advertiser app URL for a campaign. Unlike the driver templates, which
 * hardcode driver.admobihq.com, this reads NEXT_PUBLIC_APP_URL so review links
 * in staging point at staging — the same reasoning as reviewUrl() in
 * AdminAlert.tsx. Falls back to the production origin when unset, since an
 * email with no link is worse than one pointing at prod. */
export function campaignUrl(campaignId: number): string {
  const base = process.env.NEXT_PUBLIC_APP_URL?.trim() || "https://app.admobihq.com"
  return `${base.replace(/\/$/, "")}/campaigns/${campaignId}`
}

export function campaignReportUrl(campaignId: number): string {
  return campaignUrl(campaignId).replace("/campaigns/", "/reports/campaigns/")
}

/** "Run it again": the campaign's own page, asked to open Duplicate. A page that doesn't know the question ignores it. */
export function runAgainUrl(campaignId: number): string {
  return `${campaignUrl(campaignId)}?copy=duplicate`
}

/** Advertiser app URL for starting a new campaign. */
export function newCampaignUrl(): string {
  const base = process.env.NEXT_PUBLIC_APP_URL?.trim() || "https://app.admobihq.com"
  return `${base.replace(/\/$/, "")}/campaigns/new`
}

export const CampaignSubmitted = ({ name, campaignName, url, booking }: CampaignSubmittedProps) => (
  <EmailLayout preview="Your Admobi campaign is under review" questions={bookingQuestions(booking)}>
    <Hero headline="We got your campaign" status={{ tone: "info", label: "Under review" }} />

    <Section style={emailStyles.body}>
      <Text style={emailStyles.paragraph}>Hi {name},</Text>

      <Text style={emailStyles.paragraph}>
        Thanks for submitting your campaign. Our team is reviewing your brief,
        flight window, and creative now — this usually takes a day or two.
        We&apos;ll email you as soon as there&apos;s an update.
      </Text>

      <DetailsCard rows={[{ label: "Campaign", value: campaignName }]} />

      <Text style={emailStyles.paragraph}>
        No action is needed from you right now — we&apos;ll reach out if anything
        needs changing before your flight goes live.
      </Text>
    </Section>

    <Section style={emailStyles.cta}>
      <CTAButton href={url ?? process.env.NEXT_PUBLIC_APP_URL ?? "https://app.admobihq.com"}>
        View campaign status
      </CTAButton>
    </Section>
  </EmailLayout>
)
