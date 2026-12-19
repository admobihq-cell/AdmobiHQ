import * as React from "react"
import { Section, Text } from "react-email"

import { CTAButton, DetailsCard, EmailLayout, emailStyles, Hero } from "@workspace/email"

import { billingInvoicesUrl, formatKes } from "@/lib/email/templates/PaymentReceipt"

interface BillingDocumentSentProps {
  kind: "quote" | "invoice"
  number: string
  customerName: string
  totalKes: number
  /** Due date for an invoice, expiry for a quote. "21 Nov 2026". */
  dueLabel: string
  campaignName: string | null
  /** Only advertisers with an Admobi account get the button; prospects just get the PDF. */
  hasAccount: boolean
}

/** Sent with the PDF attached when ops marks a quote or invoice as sent. */
export const BillingDocumentSent = ({
  kind,
  number,
  customerName,
  totalKes,
  dueLabel,
  campaignName,
  hasAccount,
}: BillingDocumentSentProps) => {
  const noun = kind === "quote" ? "quotation" : "invoice"
  const rows = [
    { label: kind === "quote" ? "Quoted total" : "Amount due", value: `KES ${formatKes(totalKes)}` },
    { label: kind === "quote" ? "Valid until" : "Due by", value: dueLabel },
    ...(campaignName ? [{ label: "Campaign", value: campaignName }] : []),
  ]
  return (
    <EmailLayout
      preview={`${kind === "quote" ? "Quotation" : "Invoice"} ${number}: KES ${formatKes(totalKes)}`}
    >
      <Hero
        headline={kind === "quote" ? "Your quotation from Admobi" : "Your invoice from Admobi"}
        status={{ tone: "info", label: kind === "quote" ? "Quotation" : "Invoice" }}
      />

      <Section style={emailStyles.body}>
        <Text style={emailStyles.paragraph}>
          Hello {customerName}, please find {noun} {number} attached as a PDF.
        </Text>

        <DetailsCard rows={rows} />

        <Text style={emailStyles.meta}>
          Questions about this {noun}? Reply to your account manager.
        </Text>
      </Section>

      {hasAccount ? (
        <Section style={{ ...emailStyles.cta, paddingTop: "16px" }}>
          <CTAButton href={billingInvoicesUrl()}>View in Billing</CTAButton>
        </Section>
      ) : (
        <Section style={{ height: "16px" }} />
      )}
    </EmailLayout>
  )
}
