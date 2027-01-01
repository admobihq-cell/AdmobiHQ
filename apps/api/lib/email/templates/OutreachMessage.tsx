import * as React from "react"
import { Link, Section, Text } from "react-email"

import { EmailLayout, emailStyles } from "@workspace/email"

interface OutreachMessageProps {
  orgName: string
  /** Paragraphs separated by a blank line. */
  body: string
  unsubscribeUrl: string
}

export const OutreachMessage = ({ orgName, body, unsubscribeUrl }: OutreachMessageProps) => {
  const paragraphs = body
    .split(/\n{2,}/)
    .map((p) => p.trim())
    .filter(Boolean)

  return (
    <EmailLayout
      preview={paragraphs[0] ?? ""}
      reason={`You're receiving this as an owner or admin of ${orgName || "your organization"} on Admobi. Reply to this email and our team will get back to you.`}
      questions={
        <Link href={unsubscribeUrl} style={emailStyles.link}>
          Turn off these emails
        </Link>
      }
    >
      <Section style={{ ...emailStyles.body, paddingBottom: "16px" }}>
        {paragraphs.map((paragraph, i) => (
          <Text key={i} style={emailStyles.paragraph}>
            {paragraph}
          </Text>
        ))}
      </Section>
    </EmailLayout>
  )
}
