import * as React from "react"
import { Img, Section, Text } from "react-email"

import { emailColors, emailStyles } from "../theme"
import { Hero } from "./Hero"

type PhotoHeroProps = {
  /** Hosted on admobihq.com. Absent until the image exists: falls back to Hero. */
  src?: string
  alt: string
  headline: string
  subline?: string
}

/** Image across the top of the card with the headline below it. The message
 * stands without the image, because many inboxes block images by default. */
export function PhotoHero({ src, alt, headline, subline }: PhotoHeroProps) {
  if (!src) return <Hero headline={headline} subline={subline} />
  return (
    <>
      <Img
        src={src}
        alt={alt}
        width={560}
        style={{ display: "block", height: "auto", maxWidth: "100%", width: "100%" }}
      />
      <Section style={{ padding: "22px 24px 0" }}>
        <Text style={{ ...emailStyles.heading, color: emailColors.ink, margin: "0 0 12px" }}>{headline}</Text>
        {subline ? <Text style={emailStyles.paragraph}>{subline}</Text> : null}
      </Section>
    </>
  )
}
