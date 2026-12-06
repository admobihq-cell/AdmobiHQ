import * as React from "react"

import { emailColors, emailFonts, emailType } from "../theme"

type ReceiptTableProps = {
  lines: { description: string; amount: string }[]
  /** Amounts are preformatted strings, e.g. "KES 48,000". */
  total: { label: string; amount: string }
}

const base = {
  fontFamily: emailFonts.ui,
  overflowWrap: "anywhere" as const,
  padding: "10px 0",
  verticalAlign: "top" as const,
}

export function ReceiptTable({ lines, total }: ReceiptTableProps) {
  return (
    <table role="presentation" width="100%" cellPadding={0} cellSpacing={0} border={0} style={{ margin: "4px 0 18px" }}>
      <tbody>
        {lines.map((line, index) => (
          <tr key={`${index}-${line.description}`}>
            <td
              style={{
                ...base,
                borderTop: `1px solid ${emailColors.border}`,
                color: emailColors.muted,
                fontSize: emailType.secondary.fontSize,
                lineHeight: emailType.secondary.lineHeight,
                paddingRight: "12px",
              }}
            >
              {line.description}
            </td>
            <td
              style={{
                ...base,
                borderTop: `1px solid ${emailColors.border}`,
                color: emailColors.ink,
                fontSize: emailType.secondary.fontSize,
                fontWeight: 600,
                lineHeight: emailType.secondary.lineHeight,
                textAlign: "right",
                whiteSpace: "nowrap",
              }}
            >
              {line.amount}
            </td>
          </tr>
        ))}
        <tr>
          <td
            style={{
              ...base,
              borderTop: `2px solid ${emailColors.ink}`,
              color: emailColors.ink,
              fontSize: emailType.body.fontSize,
              fontWeight: 600,
              lineHeight: "22px",
              paddingRight: "12px",
            }}
          >
            {total.label}
          </td>
          <td
            style={{
              ...base,
              borderTop: `2px solid ${emailColors.ink}`,
              color: emailColors.ink,
              fontSize: emailType.body.fontSize,
              fontWeight: 600,
              lineHeight: "22px",
              textAlign: "right",
              whiteSpace: "nowrap",
            }}
          >
            {total.amount}
          </td>
        </tr>
      </tbody>
    </table>
  )
}
