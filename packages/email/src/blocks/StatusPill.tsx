import * as React from "react"

import { emailColors, emailFonts, emailType, type StatusTone } from "../theme"

const tones: Record<StatusTone, { color: string; backgroundColor: string }> = {
  success: { color: emailColors.success, backgroundColor: emailColors.successBg },
  warning: { color: emailColors.warning, backgroundColor: emailColors.warningBg },
  danger: { color: emailColors.danger, backgroundColor: emailColors.dangerBg },
  info: { color: emailColors.info, backgroundColor: emailColors.infoBg },
}

type StatusPillProps = {
  tone: StatusTone
  children: React.ReactNode
}

/** Status is always words; colour only reinforces it. */
export function StatusPill({ tone, children }: StatusPillProps) {
  return (
    <span
      style={{
        ...tones[tone],
        display: "inline-block",
        borderRadius: "99px",
        fontFamily: emailFonts.ui,
        fontSize: emailType.label.fontSize,
        fontWeight: 600,
        lineHeight: emailType.label.lineHeight,
        padding: "5px 12px",
      }}
    >
      {children}
    </span>
  )
}
