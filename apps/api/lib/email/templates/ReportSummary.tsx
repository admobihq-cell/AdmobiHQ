import * as React from "react"
import { Section, Text } from "react-email"

import { CTAButton, DetailsCard, EmailLayout, emailStyles, Hero } from "@workspace/email"

interface ReportSummaryProps {
  name: string
  title: string
  intro: string
  /** The period's totals. Leave money out for someone who may not see it. */
  rows: { label: string; value: string }[]
  /** One line per campaign that ran. */
  campaigns: { label: string; value: string }[]
  note?: string
  cta: { label: string; href: string }
}

const MOST = 20

/** The monthly report and the weekly summary. */
export const ReportSummary = ({ name, title, intro, rows, campaigns, note, cta }: ReportSummaryProps) => (
  <EmailLayout preview={title}>
    <Hero headline={title} tone="ink" />

    <Section style={emailStyles.body}>
      <Text style={emailStyles.paragraph}>Hi {name},</Text>
      <Text style={emailStyles.paragraph}>{intro}</Text>
      <DetailsCard rows={rows} />
      {campaigns.length > 0 ? <Text style={emailStyles.paragraph}>Campaigns that ran:</Text> : null}
      <DetailsCard rows={campaigns.slice(0, MOST)} />
      {campaigns.length > MOST ? <Text style={emailStyles.paragraph}>And {campaigns.length - MOST} more.</Text> : null}
      {note ? <Text style={emailStyles.paragraph}>{note}</Text> : null}
    </Section>

    <Section style={emailStyles.cta}>
      <CTAButton href={cta.href}>{cta.label}</CTAButton>
    </Section>
  </EmailLayout>
)
