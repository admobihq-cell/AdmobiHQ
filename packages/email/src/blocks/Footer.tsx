import * as React from "react"
import { Link, Section, Text } from "react-email"

import { emailStyles } from "../theme"

type FooterProps = {
  /** Why this person got the email, e.g. "a payment was made on your account". */
  reason?: string
  /** Replaces "Questions? Reply to this email." */
  questions?: React.ReactNode
}

export function Footer({ reason, questions }: FooterProps) {
  return (
    <Section style={emailStyles.footer}>
      {reason ? <Text style={emailStyles.footerText}>{reason}</Text> : null}
      <Text style={emailStyles.footerText}>{questions ?? "Questions? Reply to this email."}</Text>
      <Text style={emailStyles.footerText}>
        <Link href="https://admobihq.com" style={emailStyles.link}>
          admobihq.com
        </Link>
        {" · Admobi, LED taxi-top advertising in Kenya"}
      </Text>
    </Section>
  )
}
