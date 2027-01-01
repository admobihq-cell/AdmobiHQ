import { afterAll, beforeAll, describe, expect, it } from "vitest"
import * as Sentry from "@sentry/nextjs"

import { scrubOptions, scrubText } from "./scrub.mjs"

const TOKEN = "Zk3-aVeryLong_Secret.sig9"

describe("scrubText", () => {
  it.each([
    [`GET /report/${TOKEN}`, "GET /report/[token]"],
    [`https://app.admobihq.com/feedback/${TOKEN}?a=1#b`, "https://app.admobihq.com/feedback/[token]?a=1#b"],
    [`/unsubscribe/${TOKEN}`, "/unsubscribe/[token]"],
    [`/v1/public/campaign-reports/${TOKEN}/pdf`, "/v1/public/campaign-reports/[token]/pdf"],
    [`/v1/public/campaign-feedback/${TOKEN}`, "/v1/public/campaign-feedback/[token]"],
    [`/booking/${TOKEN}?reference=abc`, "/booking/[token]?reference=abc"],
    [`/v1/public/bookings/${TOKEN}/submit`, "/v1/public/bookings/[token]/submit"],
    [`/invitations/${TOKEN}`, "/invitations/[token]"],
    [`/v1/customer/org/invitations/accept/${TOKEN}`, "/v1/customer/org/invitations/accept/[token]"],
    [`/v1/customer/org/invitations/decline/${TOKEN}`, "/v1/customer/org/invitations/decline/[token]"],
    [`/auth/login?redirect_url=%2Finvitations%2F${TOKEN}&x=1`, "/auth/login?redirect_url=%2Finvitations%2F[token]&x=1"],
    [`/report/[token]?nxtPtoken=${TOKEN}&_rsc=1`, "/report/[token]?nxtPtoken=[token]&_rsc=1"],
    [`["",{"children":["report",{"children":[["token","${TOKEN}","d"],{}]}]}]`, `["",{"children":["report",{"children":[["token","[token]","d"],{}]}]}]`],
    [`%5B%22token%22%2C%22${TOKEN}%22%2C%22d%22%5D`, "%5B%22token%22%2C%22[token]%22%2C%22d%22%5D"],
    [`from /report/${TOKEN} to /feedback/${TOKEN}`, "from /report/[token] to /feedback/[token]"],
  ])("hides the secret in %s", (from, to) => expect(scrubText(from)).toBe(to))

  it.each([
    "/bookings/123", "/v1/bookings/123/payment", "/v1/customer/org/invitations/42", "/reports/campaigns/7", "/v1/customer/reports/overview",
    "/report/[token]", "/booking/:token", "/invitations/accept", "/bookings", "a report/summary of things", "/settings/notifications",
  ])("leaves %s readable", (text) => expect(scrubText(text)).toBe(text))
})

/** Through the real SDK, so the events have the shape it builds. */
describe("what leaves for Sentry", () => {
  const sent = []
  beforeAll(() => {
    Sentry.init({
      dsn: "https://a@o1.ingest.sentry.io/1",
      tracesSampleRate: 1,
      sendDefaultPii: true,
      transport: () => ({ send: async (envelope) => (sent.push(envelope), {}), flush: async () => true }),
      ...scrubOptions,
    })
  })
  afterAll(() => Sentry.close())
  const flushed = async () => {
    await Sentry.flush(2000)
    return sent.splice(0)
  }
  const events = (envelopes, type) => envelopes.flatMap(([, items]) => items.filter(([h]) => h.type === type).map(([, body]) => body))

  it("has no secret in a transaction, its spans or the envelope header", async () => {
    await Sentry.startSpan(
      { name: `GET /report/${TOKEN}`, op: "http.server", attributes: { "http.target": `/report/${TOKEN}`, "url.full": `https://app.test/report/${TOKEN}`, "sentry.source": "route" } },
      () =>
        Sentry.startSpan(
          { name: `GET https://api.test/v1/public/campaign-reports/${TOKEN}`, op: "http.client", attributes: { url: `https://api.test/v1/public/campaign-reports/${TOKEN}` } },
          () => null,
        ),
    )
    const envelopes = await flushed()
    const [event] = events(envelopes, "transaction")
    expect(event.transaction).toBe("GET /report/[token]")
    expect(event.contexts.trace.data["http.target"]).toBe("/report/[token]")
    expect(event.spans[0].description).toBe("GET https://api.test/v1/public/campaign-reports/[token]")
    expect(JSON.stringify(envelopes)).not.toContain(TOKEN)
  })

  it("has no secret in an error from a request, or in its breadcrumbs", async () => {
    Sentry.addBreadcrumb({ category: "fetch", message: `GET /booking/${TOKEN}`, data: { url: `https://app.test/booking/${TOKEN}`, status_code: 500 } })
    Sentry.captureRequestError(
      new Error(`Failed on /invitations/${TOKEN}`),
      { path: `/report/${TOKEN}?_rsc=1`, method: "GET", headers: { referer: `https://app.test/feedback/${TOKEN}`, "x-now-route-matches": `1=${TOKEN}` } },
      { routerKind: "App Router", routePath: "/report/[token]", routeType: "render" },
    )
    const envelopes = await flushed()
    const [event] = events(envelopes, "event")
    expect(event.contexts.nextjs.request_path).toBe("/report/[token]?_rsc=1")
    expect(event.breadcrumbs.at(-1).data).toMatchObject({ url: "https://app.test/booking/[token]", status_code: 500 })
    expect(event.exception.values[0].value).toBe("Failed on /invitations/[token]")
    expect(JSON.stringify(envelopes)).not.toContain(TOKEN)
  })

  it("has no secret in a span sent on its own", () => {
    expect(scrubOptions.beforeSendSpan({ description: `/invitations/${TOKEN}`, data: { transaction: `/booking/${TOKEN}` } })).toEqual({
      description: "/invitations/[token]",
      data: { transaction: "/booking/[token]" },
    })
  })

  it("keeps an event that refers to itself", () => {
    const event = { transaction: `/report/${TOKEN}`, contexts: {} }
    event.contexts.self = event
    expect(scrubOptions.beforeSend(event).transaction).toBe("/report/[token]")
  })
})
