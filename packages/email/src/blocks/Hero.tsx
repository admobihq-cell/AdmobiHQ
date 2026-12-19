import * as React from "react"
import { Section, Text } from "react-email"

import { emailColors, emailStyles, type StatusTone } from "../theme"
import { StatusPill } from "./StatusPill"

type HeroProps = {
  headline: string
  subline?: string
  tone?: "brand" | "ink"
  status?: { tone: StatusTone; label: string }
}

/** Full-width band at the top of the card. The status pill is the only thing
 * allowed above the headline: no eyebrow or kicker label. */
export function Hero({ headline, subline, tone = "brand", status }: HeroProps) {
  return (
    <Section
      style={{
        backgroundColor: tone === "ink" ? emailColors.heroInk : emailColors.primary,
        padding: "26px 24px 24px",
      }}
    >
      {status ? <StatusPill tone={status.tone}>{status.label}</StatusPill> : null}
      <Text
        style={{
          ...emailStyles.heading,
          color: emailColors.primaryText,
          margin: status ? "14px 0 0" : "0",
        }}
      >
        {headline}
      </Text>
      {subline ? (
        <Text
          style={{
            ...emailStyles.paragraph,
            color: emailColors.primaryText,
            margin: "8px 0 0",
          }}
        >
          {subline}
        </Text>
      ) : null}
    </Section>
  )
}
