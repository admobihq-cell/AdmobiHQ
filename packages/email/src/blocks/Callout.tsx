import * as React from "react"

import { emailColors, emailFonts, emailType } from "../theme"

type CalloutProps = {
  tone: "info" | "warning" | "note"
  title?: string
  children: React.ReactNode
}

const tones = {
  info: { backgroundColor: emailColors.infoBg, borderColor: emailColors.info },
  warning: { backgroundColor: emailColors.warningBg, borderColor: emailColors.warning },
  note: { backgroundColor: emailColors.canvas, borderColor: emailColors.border },
} as const

/** Tinted box with a full 1px border. Never a thick side stripe. */
export function Callout({ tone, title, children }: CalloutProps) {
  const { backgroundColor, borderColor } = tones[tone]
  return (
    <table role="presentation" width="100%" cellPadding={0} cellSpacing={0} border={0} style={{ margin: "0 0 18px" }}>
      <tbody>
        <tr>
          <td
            style={{
              backgroundColor,
              border: `1px solid ${borderColor}`,
              borderRadius: "8px",
              color: emailColors.ink,
              fontFamily: emailFonts.ui,
              fontSize: emailType.secondary.fontSize,
              lineHeight: emailType.secondary.lineHeight,
              overflowWrap: "anywhere",
              padding: "12px 14px",
            }}
          >
            {title ? <div style={{ fontWeight: 600, marginBottom: "4px" }}>{title}</div> : null}
            {children}
          </td>
        </tr>
      </tbody>
    </table>
  )
}
