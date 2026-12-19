import * as React from "react"
import { Section, Text } from "react-email"

import { CTAButton, EmailLayout, emailStyles, Hero } from "@workspace/email"

interface AdvertiserOrgInviteProps {
  orgName: string
  inviterName: string
  acceptUrl: string
}

export function advertiserInviteAcceptUrl(token: string): string {
  const base = process.env.NEXT_PUBLIC_APP_URL?.trim() || "https://app.admobihq.com"
  return `${base.replace(/\/$/, "")}/invitations/${encodeURIComponent(token)}`
}

export const AdvertiserOrgInvite = ({
  orgName,
  inviterName,
  acceptUrl,
}: AdvertiserOrgInviteProps) => (
  <EmailLayout preview={`You've been invited to ${orgName} on Admobi`}>
    <Hero headline="You're invited" status={{ tone: "info", label: "Invitation" }} />

    <Section style={emailStyles.body}>
      <Text style={emailStyles.paragraph}>
        {inviterName} invited you to join <strong>{orgName || "their organization"}</strong> on
        Admobi — so you can work on campaigns together.
      </Text>

      <Text style={emailStyles.paragraph}>
        If you weren&apos;t expecting this, you can ignore the email — nothing happens until you
        accept.
      </Text>
    </Section>

    <Section style={emailStyles.cta}>
      <CTAButton href={acceptUrl}>Accept invitation</CTAButton>
    </Section>
  </EmailLayout>
)
