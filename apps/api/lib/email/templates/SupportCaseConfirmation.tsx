import * as React from "react"
import { Section, Text } from "react-email"

import { DetailsCard, EmailLayout, emailStyles, Hero } from "@workspace/email"

interface SupportCaseConfirmationProps {
  name: string
  caseId: number
  subject: string
}

export const SupportCaseConfirmation = ({
  name,
  caseId,
  subject,
}: SupportCaseConfirmationProps) => (
  <EmailLayout preview={`We received your support request — case #${caseId}`}>
    <Hero headline="We've got your request" status={{ tone: "info", label: "Case open" }} />

    <Section style={emailStyles.body}>
      <Text style={emailStyles.paragraph}>Hi {name},</Text>

      <Text style={emailStyles.paragraph}>
        Thanks for reaching out. Your case is open and the Admobi team will
        reply here as soon as they have an update.
      </Text>

      <DetailsCard
        rows={[
          { label: "Case", value: `#${caseId}` },
          { label: "Subject", value: subject },
        ]}
      />

      <Text style={emailStyles.paragraph}>
        You can add more detail or check for a reply any time from the Admobi
        app under Settings → Help &amp; contact.
      </Text>
    </Section>
  </EmailLayout>
)
