import { describe, expect, it } from "vitest"

import { EMAIL_IMAGE_BASE, emailColors, emailType } from "./theme"

function channel(value: number): number {
  const c = value / 255
  return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
}

function luminance(hex: string): number {
  const n = parseInt(hex.slice(1), 16)
  return (
    0.2126 * channel((n >> 16) & 255) +
    0.7152 * channel((n >> 8) & 255) +
    0.0722 * channel(n & 255)
  )
}

/** WCAG 2 contrast ratio between two #rrggbb colours. */
function contrast(fg: string, bg: string): number {
  const a = luminance(fg)
  const b = luminance(bg)
  return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05)
}

const c = emailColors

const pairs: Array<[string, string, string]> = [
  ["ink on surface", c.ink, c.surface],
  ["muted on surface", c.muted, c.surface],
  ["faint on surface", c.faint, c.surface],
  ["faint on canvas", c.faint, c.canvas],
  ["primary on surface", c.primary, c.surface],
  ["primary on canvas", c.primary, c.canvas],
  ["primaryText on primary", c.primaryText, c.primary],
  ["surface on heroInk", c.surface, c.heroInk],
  ["success on successBg", c.success, c.successBg],
  ["warning on warningBg", c.warning, c.warningBg],
  ["danger on dangerBg", c.danger, c.dangerBg],
  ["info on infoBg", c.info, c.infoBg],
]

describe("email theme", () => {
  it.each(pairs)("%s meets 4.5:1", (_name, fg, bg) => {
    expect(contrast(fg, bg)).toBeGreaterThanOrEqual(4.5)
  })

  it("no emailType size is below 12px", () => {
    for (const [name, style] of Object.entries(emailType)) {
      expect(parseInt(style.fontSize, 10), name).toBeGreaterThanOrEqual(12)
    }
  })

  it("headline is within 26-30px", () => {
    const size = parseInt(emailType.headline.fontSize, 10)
    expect(size).toBeGreaterThanOrEqual(26)
    expect(size).toBeLessThanOrEqual(30)
  })
})

describe("EMAIL_IMAGE_BASE", () => {
  it("points at the public email image folder over https with no trailing slash", () => {
    expect(EMAIL_IMAGE_BASE).toBe("https://admobihq.com/email")
  })
})
