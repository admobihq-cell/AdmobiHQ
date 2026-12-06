import * as React from "react"

import { emailColors, emailFonts, emailType } from "../theme"

type BulletListProps = {
  items: string[]
}

/** Plain bulleted list for "what we will cover" style content. */
export function BulletList({ items }: BulletListProps) {
  if (items.length === 0) return null
  return (
    <ul
      style={{
        color: emailColors.muted,
        fontFamily: emailFonts.ui,
        fontSize: emailType.secondary.fontSize,
        lineHeight: emailType.secondary.lineHeight,
        margin: "0",
        paddingLeft: "18px",
      }}
    >
      {items.map((item, index) => (
        <li key={`${index}-${item}`} style={{ margin: "0 0 4px", overflowWrap: "anywhere" }}>
          {item}
        </li>
      ))}
    </ul>
  )
}
