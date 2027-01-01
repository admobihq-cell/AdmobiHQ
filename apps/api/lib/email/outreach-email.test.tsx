import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { BOOKING_MAIL, getSupportEmail } from "@/lib/email/config"
import { renderTemplate } from "@/lib/email/render-template"
import { sendEmail, sendEmailBatch } from "@/lib/email/send-email"
import { MoneyUpdate } from "@/lib/email/templates/MoneyUpdate"
import { HolidayGreeting } from "@/lib/email/templates/HolidayGreeting"
import { OutreachMessage } from "@/lib/email/templates/OutreachMessage"

describe("OutreachMessage", () => {
  it("renders each paragraph and says why the reader got it", async () => {
    const html = await renderTemplate(OutreachMessage, {
      orgName: "Sunrise Foods",
      body: "Hi Ann,\n\nWe can help.\n\nThe Admobi team",
      unsubscribeUrl: "https://app.admobihq.com/unsubscribe/abc",
    })
    expect(html).toContain("Hi Ann,")
    expect(html).toContain("We can help.")
    expect(html).toContain("The Admobi team")
    expect(html).toContain("owner or admin of Sunrise Foods")
    expect(html).toMatch(/href="https:\/\/app\.admobihq\.com\/unsubscribe\/abc"[^>]*>Turn off these emails</)
  })
})

describe("a picture in a message", () => {
  const image = { url: "https://store.example.com/flag.png", alt: "The Kenyan flag" }
  it.each([
    ["OutreachMessage", OutreachMessage, { orgName: "Sunrise Foods", body: "Hi Ann", unsubscribeUrl: "https://app.admobihq.com/unsubscribe/abc" }],
    ["HolidayGreeting", HolidayGreeting, { title: "Happy Jamhuri Day", body: "Hi Ann" }],
  ])("%s shows it with its description, and has none without", async (_name, template, props) => {
    const html = await renderTemplate(template as never, { ...props, image } as never)
    expect(html).toMatch(/<img[^>]*alt="The Kenyan flag"[^>]*src="https:\/\/store\.example\.com\/flag\.png"/)
    expect(html).toContain("Hi Ann")
    expect(await renderTemplate(template as never, props as never)).not.toContain("flag.png")
  })
})

describe("a booking email", () => {
  it("says how to get help, and which campaign to quote", async () => {
    const html = await renderTemplate(MoneyUpdate, { title: "T", body: "B", booking: { id: 5266, name: "Java Launch" } })
    expect(html).toContain("https://admobihq.com/help/contact")
    expect(html).toMatch(/5266[^]*Java Launch/)
    expect(await renderTemplate(MoneyUpdate, { title: "T", body: "B" })).not.toContain("help/contact")
  })
})

describe("getSupportEmail", () => {
  it("defaults to the support inbox", () => {
    vi.stubEnv("SUPPORT_EMAIL", "")
    expect(getSupportEmail()).toBe("support@admobihq.com")
    vi.unstubAllEnvs()
  })
})

describe("sending", () => {
  const fetchMock = vi.fn()
  beforeEach(() => {
    vi.stubGlobal("fetch", fetchMock)
    vi.stubEnv("NODE_ENV", "test")
    fetchMock.mockReset()
  })
  afterEach(() => {
    vi.unstubAllGlobals()
    vi.unstubAllEnvs()
  })

  const messages = (n: number) =>
    Array.from({ length: n }, (_, i) => ({ to: `p${i}@example.com`, subject: "S", html: "<p>h</p>" }))

  it("sends 250 messages as three batch calls with reply-to", async () => {
    fetchMock.mockResolvedValue({ ok: true, text: async () => "" })
    const result = await sendEmailBatch(messages(250), { replyTo: "support@admobihq.com", pauseMs: 0 })

    expect(result).toEqual({ sent: 250, failed: 0 })
    expect(fetchMock).toHaveBeenCalledTimes(3)
    const [url, init] = fetchMock.mock.calls[0]!
    expect(url).toBe("https://api.resend.com/emails/batch")
    const body = JSON.parse(init.body)
    expect(body).toHaveLength(100)
    expect(body[0]).toMatchObject({ to: ["p0@example.com"], reply_to: "support@admobihq.com", subject: "S" })
    expect(JSON.parse(fetchMock.mock.calls[2]![1].body)).toHaveLength(50)
  })

  it("counts a failed chunk as failed and does not throw", async () => {
    fetchMock
      .mockResolvedValueOnce({ ok: true, text: async () => "" })
      .mockResolvedValueOnce({ ok: false, text: async () => "boom" })
      .mockResolvedValueOnce({ ok: true, text: async () => "" })
    const result = await sendEmailBatch(messages(250), { pauseMs: 0 })
    expect(result).toEqual({ sent: 150, failed: 100 })
  })

  it("counts a thrown request as failed", async () => {
    fetchMock.mockRejectedValue(new Error("network"))
    expect(await sendEmailBatch(messages(3), { pauseMs: 0 })).toEqual({ sent: 0, failed: 3 })
  })

  it("retries a rate-limited chunk once and then counts it as sent", async () => {
    fetchMock
      .mockResolvedValueOnce({ ok: false, status: 429, headers: { get: () => "0" }, text: async () => "slow down" })
      .mockResolvedValueOnce({ ok: true, status: 200, headers: { get: () => null }, text: async () => "" })
    expect(await sendEmailBatch(messages(5), { pauseMs: 0 })).toEqual({ sent: 5, failed: 0 })
    expect(fetchMock).toHaveBeenCalledTimes(2)
  })

  it("gives up after one retry when Resend keeps rate limiting", async () => {
    fetchMock.mockResolvedValue({ ok: false, status: 429, headers: { get: () => "0" }, text: async () => "slow down" })
    expect(await sendEmailBatch(messages(5), { pauseMs: 0 })).toEqual({ sent: 0, failed: 5 })
    expect(fetchMock).toHaveBeenCalledTimes(2)
  })

  it("sends booking mail from the bookings address, with replies to an inbox that receives", async () => {
    fetchMock.mockResolvedValue({ ok: true, text: async () => "" })
    await sendEmail("a@example.com", "S", "<p>h</p>", BOOKING_MAIL)
    const body = JSON.parse(fetchMock.mock.calls[0]![1].body)
    expect(body.from).toContain("bookings@mail.admobihq.com")
    expect(body.reply_to).toBe("bookings@admobihq.com")
  })

  it("passes replyTo through sendEmail as reply_to", async () => {
    fetchMock.mockResolvedValue({ ok: true, text: async () => "" })
    await sendEmail("a@example.com", "S", "<p>h</p>", { replyTo: "support@admobihq.com" })
    expect(JSON.parse(fetchMock.mock.calls[0]![1].body).reply_to).toBe("support@admobihq.com")
  })
})
