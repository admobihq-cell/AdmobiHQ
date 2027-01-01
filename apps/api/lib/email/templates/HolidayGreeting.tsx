import * as React from "react"
import { Section, Text } from "react-email"

import { EmailLayout, emailStyles, Hero, PhotoHero } from "@workspace/email"

interface HolidayGreetingProps {
  title: string
  /** Paragraphs separated by a blank line. */
  body: string
  image?: { url: string; alt: string }
}

/** One holiday's greeting. `sendNotices` adds the line that turns these emails off. */
export const HolidayGreeting = ({ title, body, image }: HolidayGreetingProps) => {
  const paragraphs = body
    .split(/\n{2,}/)
    .map((p) => p.trim())
    .filter(Boolean)

  return (
    <EmailLayout preview={paragraphs[1] ?? paragraphs[0] ?? title}>
      {image ? <PhotoHero src={image.url} alt={image.alt} headline={title} /> : <Hero headline={title} tone="ink" />}
      <Section style={{ ...emailStyles.body, paddingBottom: "16px" }}>
        {paragraphs.map((paragraph, i) => (
          <Text key={i} style={{ ...emailStyles.paragraph, whiteSpace: "pre-line" }}>
            {paragraph}
          </Text>
        ))}
      </Section>
    </EmailLayout>
  )
}
