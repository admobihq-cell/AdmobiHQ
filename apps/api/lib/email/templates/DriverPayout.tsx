import * as React from "react"
import { Section, Text } from "react-email"

import { DetailsCard, EmailLayout, emailStyles, Hero, Timeline } from "@workspace/email"

interface DriverPayoutProps {
  name: string
  /** Preformatted, e.g. "KES 4,200". */
  amount: string
  /** What it pays for, e.g. "November 2026". */
  period: string
  reference: string
}

/** Sent once Paystack confirms a driver's transfer. */
export const DriverPayout = ({ name, amount, period, reference }: DriverPayoutProps) => (
  <EmailLayout preview={`${amount} paid to you`}>
    <Hero headline={`${amount} has been paid`} status={{ tone: "success", label: "Paid" }} />

    <Section style={emailStyles.body}>
      <Text style={emailStyles.paragraph}>Hi {name},</Text>
      <Text style={emailStyles.paragraph}>Your earnings for this period have been sent.</Text>

      <Timeline
        steps={[
          { label: "Saved", state: "done" },
          { label: "Sending", state: "done" },
          { label: "Paid", state: "done" },
        ]}
      />

      <DetailsCard
        rows={[
          { label: "Amount", value: amount },
          { label: "Period", value: period },
          { label: "Reference", value: reference },
        ]}
      />
    </Section>
  </EmailLayout>
)
