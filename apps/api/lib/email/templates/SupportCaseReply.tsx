import * as React from "react"
import { Section, Text } from "react-email"

import { Callout, DetailsCard, EmailLayout, emailStyles, Hero } from "@workspace/email"

interface SupportCaseReplyProps {
  name: string
  caseId: number
  subject: string
  reply: string
}

export const SupportCaseReply = ({ name, caseId, subject, reply }: SupportCaseReplyProps) => (
  <EmailLayout preview={`New reply on case #${caseId}`}>
    <Hero headline="Admobi replied to your case" status={{ tone: "info", label: "New reply" }} />

    <Section style={emailStyles.body}>
      <Text style={emailStyles.paragraph}>Hi {name},</Text>

      <DetailsCard
        rows={[
          { label: "Case", value: `#${caseId}` },
          { label: "Subject", value: subject },
        ]}
      />

      <Callout tone="note" title="Our reply">
        <span style={{ whiteSpace: "pre-line" }}>{reply}</span>
      </Callout>

      <Text style={emailStyles.paragraph}>
        View the full conversation or reply from the Admobi app under Settings →
        Help &amp; contact.
      </Text>
    </Section>
  </EmailLayout>
)
