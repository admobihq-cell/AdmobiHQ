import { describe, expect, it } from "vitest"

import { renderBlock } from "../test-utils"
import { BulletList } from "./BulletList"
import { Callout } from "./Callout"
import { DetailsCard } from "./DetailsCard"
import { PhotoHero } from "./PhotoHero"
import { ReceiptTable } from "./ReceiptTable"
import { Timeline } from "./Timeline"

describe("DetailsCard", () => {
  it("renders each label and value", async () => {
    const html = await renderBlock(
      <DetailsCard
        rows={[
          { label: "Campaign", value: "Safaricom Festive Push" },
          { label: "Flight", value: "12 Jan to 8 Feb" },
        ]}
      />,
    )
    for (const text of ["Campaign", "Safaricom Festive Push", "Flight", "12 Jan to 8 Feb"]) {
      expect(html).toContain(text)
    }
  })

  it("renders nothing at all when there are no rows", async () => {
    const html = await renderBlock(<DetailsCard rows={[]} />)
    expect(html).not.toContain("<table")
    expect(html).not.toContain("border-top")
  })

  it("wraps a 120-character value instead of overflowing", async () => {
    const html = await renderBlock(
      <DetailsCard rows={[{ label: "Campaign", value: "W".repeat(120) }]} />,
    )
    expect(html).toMatch(/overflow-wrap:anywhere/)
  })

  it("never sets a fixed pixel width on its cells", async () => {
    const html = await renderBlock(
      <DetailsCard rows={[{ label: "Campaign", value: "x" }]} />,
    )
    expect(html).not.toMatch(/<td[^>]+width="\d+"/)
    expect(html).not.toMatch(/width:\d+px/)
  })
})

describe("DetailsCard values", () => {
  it("accepts a link as a value, not only text", async () => {
    const html = await renderBlock(
      <DetailsCard rows={[{ label: "Email", value: <a href="mailto:amina@example.com">amina@example.com</a> }]} />,
    )
    expect(html).toContain('href="mailto:amina@example.com"')
  })
})

describe("BulletList", () => {
  it("renders each item as a list entry", async () => {
    const html = await renderBlock(<BulletList items={["Corridor coverage", "Creative formats"]} />)
    expect(html).toMatch(/<li[^>]*>Corridor coverage<\/li>/)
    expect(html).toMatch(/<li[^>]*>Creative formats<\/li>/)
  })

  it("renders nothing for an empty list", async () => {
    const html = await renderBlock(<BulletList items={[]} />)
    expect(html).not.toContain("<ul")
  })

  it("wraps a very long item", async () => {
    const html = await renderBlock(<BulletList items={["x".repeat(120)]} />)
    expect(html).toMatch(/overflow-wrap:anywhere/)
  })
})

describe("Timeline", () => {
  it("states each step in words as well as colour", async () => {
    const html = await renderBlock(
      <Timeline
        steps={[
          { label: "Approved", when: "Today", state: "done" },
          { label: "Installed on taxis", when: "By 11 Jan", state: "current" },
          { label: "Goes live", when: "12 Jan", state: "upcoming" },
        ]}
      />,
    )
    for (const text of ["Done", "In progress", "Upcoming", "Installed on taxis", "By 11 Jan"]) {
      expect(html).toContain(text)
    }
  })
})

describe("Callout", () => {
  it("renders the title only when given", async () => {
    const withTitle = await renderBlock(
      <Callout tone="info" title="Heads up">
        Body text
      </Callout>,
    )
    const without = await renderBlock(<Callout tone="note">Body text</Callout>)
    expect(withTitle).toContain("Heads up")
    expect(withTitle).toContain("Body text")
    expect(without).toContain("Body text")
    expect(without).not.toContain("Heads up")
  })

  it("puts the title on its own line, apart from the body", async () => {
    const html = await renderBlock(
      <Callout tone="note" title="Notes from the team">
        Creative looks great.
      </Callout>,
    )
    expect(html).toMatch(/<div[^>]*>Notes from the team<\/div>/)
  })

  it("uses a full border and never a thick single-side stripe", async () => {
    const html = await renderBlock(<Callout tone="warning">x</Callout>)
    expect(html).not.toMatch(/border-(left|right):\s*[2-9]px/)
  })
})

describe("ReceiptTable", () => {
  it("renders lines and a total row", async () => {
    const html = await renderBlock(
      <ReceiptTable
        lines={[
          { description: "LED taxi-top flight", amount: "KES 44,800" },
          { description: "Setup and installation", amount: "KES 3,200" },
        ]}
        total={{ label: "Total paid", amount: "KES 48,000" }}
      />,
    )
    for (const text of ["LED taxi-top flight", "KES 44,800", "Setup and installation", "KES 3,200", "Total paid", "KES 48,000"]) {
      expect(html).toContain(text)
    }
  })
})

describe("PhotoHero", () => {
  it("renders the image with alt text and the headline as text", async () => {
    const html = await renderBlock(
      <PhotoHero
        src="https://admobihq.com/email/hero-welcome.jpg"
        alt="An Admobi taxi-top screen on a white SUV"
        headline="Welcome to Admobi, Amina"
      />,
    )
    expect(html).toMatch(/<img[^>]+alt="An Admobi taxi-top screen on a white SUV"/)
    expect(html).toContain("Welcome to Admobi, Amina")
  })

  it("falls back to the plain hero band with no image when src is absent", async () => {
    const html = await renderBlock(<PhotoHero alt="unused" headline="Welcome to Admobi, Amina" />)
    expect(html).not.toContain("<img")
    expect(html).toContain("Welcome to Admobi, Amina")
  })
})
