import * as React from "react"

import { emailColors, emailFonts, emailType } from "../theme"

type DetailsCardProps = {
  /** `value` may be a link (email, phone, map) as well as text. */
  rows: { label: string; value: React.ReactNode }[]
}

const cell = {
  borderTop: `1px solid ${emailColors.border}`,
  fontFamily: emailFonts.ui,
  fontSize: emailType.secondary.fontSize,
  lineHeight: emailType.secondary.lineHeight,
  overflowWrap: "anywhere" as const,
  padding: "10px 0",
  verticalAlign: "top" as const,
}

/** Label/value ledger. Carries figures too (impressions, days, taxis). */
export function DetailsCard({ rows }: DetailsCardProps) {
  if (rows.length === 0) return null
  return (
    <table
      role="presentation"
      width="100%"
      cellPadding={0}
      cellSpacing={0}
      border={0}
      style={{ borderBottom: `1px solid ${emailColors.border}`, margin: "4px 0 18px" }}
    >
      <tbody>
        {rows.map((row, index) => (
          <tr key={`${index}-${row.label}`}>
            <td style={{ ...cell, color: emailColors.muted, paddingRight: "12px", width: "42%" }}>
              {row.label}
            </td>
            <td style={{ ...cell, color: emailColors.ink, fontWeight: 600, textAlign: "right" }}>
              {row.value}
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  )
}
