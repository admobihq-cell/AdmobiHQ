import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { GET } from "@/app/v1/public/payment-return/route"
import { checkoutCallback } from "@/lib/payments/app-return"

const page = async (query: string) => (await GET(new Request(`http://localhost/v1/public/payment-return${query}`))).text()

describe("coming back from Paystack", () => {
  beforeEach(() => vi.stubEnv("NEXT_PUBLIC_API_URL", "https://api.example.com/"))
  afterEach(() => vi.unstubAllEnvs())

  it("sends the phone app to its own page and leaves the website alone", () => {
    expect(checkoutCallback(new Request("http://x/top-up?from=app"))).toBe("https://api.example.com/v1/public/payment-return")
    expect(checkoutCallback(new Request("http://x/top-up"))).toBeUndefined()
    expect(checkoutCallback(new Request("http://x/top-up?from=https://evil.example"))).toBeUndefined()
  })

  it("opens the app on the payment", async () => {
    expect(await page("?trxref=adm-pay-a1&reference=adm-pay-a1")).toContain('href="admobihq-app://payment-return?reference=adm-pay-a1"')
  })

  it("never prints what someone put in the address", async () => {
    const html = await page(`?reference=${encodeURIComponent('"></a></script><script>alert(1)</script>')}`)
    expect(html).not.toContain("alert(1)")
    expect(html).toContain('href="admobihq-app://payment-return"')
  })
})
