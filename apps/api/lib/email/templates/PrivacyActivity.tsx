import * as React from "react"
import { Section, Text } from "react-email"

import { DetailsCard, EmailLayout, emailStyles, Hero } from "@workspace/email"

interface PrivacyActivityProps {
  kind: "export" | "deletion"
  name: string
  /** Already formatted for Nairobi time. */
  when: string
  /** Export only: the section names included. */
  sections?: string[]
}

/** Sent after a personal data download or an account deletion, so the real owner notices if it wasn't them. */
export const PrivacyActivity = ({ kind, name, when, sections }: PrivacyActivityProps) => {
  const isExport = kind === "export"
  return (
    <EmailLayout preview={isExport ? "Your Admobi data was downloaded" : "Your Admobi account was deleted"}>
      <Hero
        headline={isExport ? "Your data was downloaded" : "Your account was deleted"}
        status={{ tone: "info", label: isExport ? "Data export" : "Account deleted" }}
      />
      <Section style={emailStyles.body}>
        <Text style={emailStyles.paragraph}>Hi {name},</Text>
        <Text style={emailStyles.paragraph}>
          {isExport
            ? "A copy of the personal data Admobi holds about you was downloaded as a PDF from your account."
            : "Your Admobi account and its personal data have been deleted, as you asked. Records we must keep by law, such as payments and invoices, are kept for 5 years."}
        </Text>
        <DetailsCard
          rows={[
            { label: "When", value: when },
            ...(isExport && sections?.length ? [{ label: "Sections", value: sections.join(", ") }] : []),
          ]}
        />
        <Text style={emailStyles.paragraph}>
          If this wasn&apos;t you, reply to this email straight away so we can secure your account.
        </Text>
      </Section>
    </EmailLayout>
  )
}
