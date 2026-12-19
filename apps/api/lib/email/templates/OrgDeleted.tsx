import * as React from "react"
import { Section, Text } from "react-email"

import { BulletList, CTAButton, DetailsCard, EmailLayout, emailStyles, Hero } from "@workspace/email"

interface OrgDeletedProps {
  orgName: string
  /** Who deleted it. */
  actorName: string
  /** Already formatted for Nairobi time. */
  when: string
}

/** Sent to every member when the owner deletes their organization. */
export const OrgDeleted = ({ orgName, actorName, when }: OrgDeletedProps) => (
  <EmailLayout preview={`${orgName} was deleted from Admobi`}>
    <Hero headline="Organization deleted" status={{ tone: "info", label: "Organization deleted" }} />

    <Section style={emailStyles.body}>
      <Text style={emailStyles.paragraph}>
        {actorName} deleted <strong>{orgName}</strong> on Admobi.
      </Text>
      <DetailsCard rows={[{ label: "When", value: when }]} />
      <Text style={emailStyles.paragraph}>What this means for you:</Text>
      <BulletList
        items={[
          "You no longer have access to its campaigns, reports, billing or team.",
          "Pending invitations, custom roles and media files not used by a campaign were removed, along with the billing email and KRA PIN.",
          "Campaign, payment and invoice records stay with Admobi, as the law requires for billing. No one can open them from an Admobi account.",
          "Your own sign-in still works. Signing in again gives you a new, empty workspace.",
        ]}
      />
      <Text style={emailStyles.paragraph}>
        If you weren&apos;t expecting this, or you need a copy of those records, reply to this
        email.
      </Text>
    </Section>

    <Section style={emailStyles.cta}>
      <CTAButton
        href={(process.env.NEXT_PUBLIC_APP_URL?.trim() || "https://app.admobihq.com").replace(/\/$/, "")}
      >
        Open Admobi
      </CTAButton>
    </Section>
  </EmailLayout>
)
