import * as React from "react"

import { emailColors, emailFonts, emailType } from "../theme"

type Step = {
  label: string
  when?: string
  state: "done" | "current" | "upcoming"
}

type TimelineProps = {
  steps: Step[]
}

const stateWord: Record<Step["state"], string> = {
  done: "Done",
  current: "In progress",
  upcoming: "Upcoming",
}

const dot: Record<Step["state"], React.CSSProperties> = {
  done: { backgroundColor: emailColors.success, border: `2px solid ${emailColors.success}` },
  current: { backgroundColor: emailColors.surface, border: `5px solid ${emailColors.primary}` },
  upcoming: { backgroundColor: emailColors.surface, border: `2px solid ${emailColors.border}` },
}

/** "What happens next". State is spelled out in words, never colour alone. */
export function Timeline({ steps }: TimelineProps) {
  if (steps.length === 0) return null
  return (
    <table role="presentation" width="100%" cellPadding={0} cellSpacing={0} border={0} style={{ margin: "2px 0 18px" }}>
      <tbody>
        {steps.map((step, index) => (
          <tr key={`${index}-${step.label}`}>
            <td style={{ paddingBottom: "14px", paddingRight: "12px", verticalAlign: "top", width: "30px" }}>
              <div
                style={{
                  ...dot[step.state],
                  borderRadius: "50%",
                  boxSizing: "border-box",
                  height: "18px",
                  marginTop: "1px",
                  width: "18px",
                }}
              />
            </td>
            <td style={{ fontFamily: emailFonts.ui, paddingBottom: "14px", verticalAlign: "top" }}>
              <div
                style={{
                  color: emailColors.ink,
                  fontSize: emailType.body.fontSize,
                  fontWeight: 600,
                  lineHeight: "20px",
                  overflowWrap: "anywhere",
                }}
              >
                {step.label}
              </div>
              <div
                style={{
                  color: emailColors.faint,
                  fontSize: emailType.secondary.fontSize,
                  lineHeight: "18px",
                }}
              >
                {[step.when, stateWord[step.state]].filter(Boolean).join(" · ")}
              </div>
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  )
}
