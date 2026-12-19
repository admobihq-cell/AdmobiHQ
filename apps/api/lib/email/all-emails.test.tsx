import { describe, expect, it } from "vitest"

import { emailFixtures } from "@/lib/email/fixtures"
import { renderTemplate } from "@/lib/email/render-template"

/** Guards every email the same way, so a new template cannot ship with an
 * unreadable size, an image with no alt text, or unescaped user text. */

const names = Object.keys(emailFixtures)

const HOSTILE = "<script>x</script>"

function hostileProps(props: Record<string, unknown>, keep: readonly string[] = []) {
  return Object.fromEntries(
    Object.entries(props).map(([key, value]) => [
      key,
      typeof value === "string" && !keep.includes(key) ? HOSTILE : value,
    ]),
  )
}

describe("every email fixture", () => {
  it("has fixtures to guard", () => {
    expect(names.length).toBeGreaterThan(0)
  })

  describe.each(names)("%s", (name) => {
    const fixture = emailFixtures[name]!

    it("links to an https URL", async () => {
      const html = await renderTemplate(fixture.component, fixture.props)
      expect(html).toMatch(/href="https:\/\/[^"]+"/)
    })

    it("has no image without alt text", async () => {
      const html = await renderTemplate(fixture.component, fixture.props)
      const images = html.match(/<img\b[^>]*>/g) ?? []
      for (const tag of images) expect(tag).toMatch(/\balt="/)
    })

    it("uses no font size below 12px", async () => {
      const html = await renderTemplate(fixture.component, fixture.props)
      const sizes = [...html.matchAll(/font-size:\s*(\d+(?:\.\d+)?)px/g)].map((m) => Number(m[1]))
      for (const size of sizes) expect(size).toBeGreaterThanOrEqual(12)
    })

    it("escapes user-provided text instead of rendering it as markup", async () => {
      const html = await renderTemplate(
        fixture.component,
        hostileProps(fixture.props, fixture.keep),
      )
      expect(html).not.toContain(HOSTILE)
    })
  })
})
