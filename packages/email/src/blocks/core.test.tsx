import { describe, expect, it } from "vitest"

import { renderBlock } from "../test-utils"
import { emailColors } from "../theme"
import { CTAButton } from "./CTAButton"
import { EmailLayout } from "./EmailLayout"
import { Hero } from "./Hero"
import { StatusPill } from "./StatusPill"

describe("Hero", () => {
  it("renders headline, subline and status label as text", async () => {
    const html = await renderBlock(
      <Hero
        headline="Your campaign is approved"
        subline="Booked for 12 Jan to 8 Feb."
        status={{ tone: "success", label: "Approved" }}
      />,
    )
    expect(html).toContain("Your campaign is approved")
    expect(html).toContain("Booked for 12 Jan to 8 Feb.")
    expect(html).toContain("Approved")
  })

  it("puts nothing above the headline except the status pill", async () => {
    const html = await renderBlock(
      <Hero headline="Headline text" status={{ tone: "success", label: "Approved" }} />,
    )
    expect(html.indexOf("Approved")).toBeLessThan(html.indexOf("Headline text"))
    // Anything else before the headline would be a label/eyebrow.
    const before = html.slice(0, html.indexOf("Headline text"))
    const textBeforeHeadline = before
      .replace(/<[^>]*>/g, " ")
      .replace(/\s+/g, " ")
      .trim()
    expect(textBeforeHeadline).toBe("Approved")
  })

  it("uses the ink background for tone ink", async () => {
    const html = await renderBlock(<Hero headline="H" tone="ink" />)
    expect(html.toLowerCase()).toContain(`background-color:${emailColors.heroInk.toLowerCase()}`)
  })

  it("wraps a 120-character headline instead of overflowing", async () => {
    const html = await renderBlock(<Hero headline={"Long".repeat(30)} />)
    expect(html).toMatch(/overflow-wrap:anywhere/)
  })
})

describe("StatusPill", () => {
  it("renders its label as text so status is never colour-only", async () => {
    const html = await renderBlock(<StatusPill tone="danger">Not approved</StatusPill>)
    expect(html).toContain("Not approved")
  })
})

describe("CTAButton", () => {
  it.each(["primary", "dark", "secondary"] as const)(
    "renders a real link with the label for variant %s",
    async (variant) => {
      const html = await renderBlock(
        <CTAButton href="https://admobihq.com/campaigns/42" variant={variant}>
          View campaign
        </CTAButton>,
      )
      expect(html).toMatch(/<a[^>]+href="https:\/\/admobihq\.com\/campaigns\/42"/)
      expect(html).toContain("View campaign")
    },
  )
})

describe("EmailLayout", () => {
  const layout = (children: React.ReactNode, reason?: string) => (
    <EmailLayout preview="Preview line" reason={reason}>
      {children}
    </EmailLayout>
  )

  it("includes preview text, a logo with alt text, and the footer link", async () => {
    const html = await renderBlock(layout(<p>Body</p>))
    expect(html).toContain("Preview line")
    expect(html).toMatch(/<img[^>]+alt="[^"]+"/)
    expect(html).toContain("admobihq.com")
  })

  it("shows the reason line only when given", async () => {
    const withReason = await renderBlock(layout(<p>x</p>, "a payment was made on your account"))
    const without = await renderBlock(layout(<p>x</p>))
    expect(withReason).toContain("a payment was made on your account")
    expect(without).not.toContain("a payment was made on your account")
  })

  it("escapes HTML-looking text instead of rendering it", async () => {
    const html = await renderBlock(layout(<p>{"<b>Amina</b>"}</p>))
    expect(html).toContain("&lt;b&gt;Amina&lt;/b&gt;")
    expect(html).not.toContain("<b>Amina</b>")
  })

  it("is fluid on phones and capped at 560px on laptops", async () => {
    const html = await renderBlock(layout(<p>x</p>))
    expect(html).toMatch(/<table[^>]+width="100%"[^>]+max-width:560px/)
    const widths = [...html.matchAll(/(?<![-\w])width[=:]\s*"?(\d+)(?:px)?/g)].map((m) => Number(m[1]))
    for (const w of widths) expect(w).toBeLessThanOrEqual(560)
  })
})
