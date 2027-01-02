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
    [`%252Finvitations%252F${TOKEN}%253Fa%253D1`, "%252Finvitations%252F[token]%253Fa%253D1"],
    [`/x?next=%25252Fbooking%25252F${TOKEN}%252526y`, "/x?next=%25252Fbooking%25252F[token]%252526y"],
    [`from /report/${TOKEN} to /feedback/${TOKEN}`, "from /report/[token] to /feedback/[token]"],
  ])("hides the secret in %s", (from, to) => expect(scrubText(from)).toBe(to))

  it.each([
    "/bookings/123", "/v1/bookings/123/payment", "/v1/customer/org/invitations/42", "/reports/campaigns/7", "/v1/customer/reports/overview",
    "/report/[token]", "/booking/:token", "/invitations/accept", "/bookings", "/v1/ops/bookings/customers", "/v1/ops/bookings/customers?q=amina",
    "app:///.next/server/app/v1/ops/bookings/route.js", "lib/bookings/public-booking.ts", "components/report/view.tsx", "bookings/a.mjs", "bookings/b.cjs",
    "at POST (C:/app/v1/ops/bookings/route.js:12:34)", "app/report/%5Btoken%5D/page-1a2b.js", "a report/summary of things", "/settings/notifications",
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

  it("leaves what the app logs alone, and still cleans the copy that is sent", async () => {
    const secret = { url: `/report/${TOKEN}`, token: TOKEN }
    const frozen = Object.freeze({ url: `/booking/${TOKEN}` })
    const deep = {}
    let end = deep
    for (let i = 0; i < 50_000; i++) end = end.next = {}
    end.url = `/feedback/${TOKEN}`
    const before = JSON.stringify(secret)
    const args = [`/invitations/${TOKEN}`, secret, frozen, deep]
    const data = Object.freeze({ arguments: args, url: `/report/${TOKEN}`, logger: "console" })
    const given = Object.freeze({ category: "console", message: `see /report/${TOKEN}`, data })

    const kept = scrubOptions.beforeBreadcrumb(given)
    expect(kept).toMatchObject({ category: "console", message: "see /report/[token]", data: { url: "/report/[token]", logger: "console" } })
    expect(kept.data.arguments).toBe(args)
    expect(args[0]).toBe(`/invitations/${TOKEN}`)
    expect(JSON.stringify(secret)).toBe(before)
    expect(data.url).toBe(`/report/${TOKEN}`)
    expect(end.url).toBe(`/feedback/${TOKEN}`)

    Sentry.addBreadcrumb(given)
    Sentry.captureException(new Error("later"))
    const envelopes = await flushed()
    expect(events(envelopes, "event")).toHaveLength(1)
    expect(JSON.stringify(envelopes)).not.toContain(TOKEN)
    expect(JSON.stringify(secret)).toBe(before)
  })

  it("drops a breadcrumb's data when it can't be read, and doesn't throw", () => {
    const data = { get url() { throw new Error("no") } }
    expect(scrubOptions.beforeBreadcrumb({ message: `/report/${TOKEN}`, data })).toEqual({ message: "/report/[token]" })
  })

  /** Reading or changing it throws, so the full clean does too. */
  const broken = () => Object.freeze({ url: `/report/${TOKEN}`, get no() { throw new Error("no") } })

  it("still sends an error it couldn't clean, without the parts that may hold an address", () => {
    const frame = { filename: `https://app.test/report/${TOKEN}`, function: "load", lineno: 3 }
    const sent = scrubOptions.beforeSend(
      Object.freeze({
        message: "broken",
        transaction: `/report/${TOKEN}`,
        release: "r1",
        tags: { app: "api", page: `/booking/${TOKEN}` },
        exception: { values: [{ type: "TypeError", value: `Failed on /invitations/${TOKEN}`, stacktrace: { frames: [frame] } }, { type: "Error" }] },
        request: broken(), contexts: { a: broken() }, breadcrumbs: [broken()], spans: [broken()], extra: broken(), sdkProcessingMetadata: broken(),
      }),
    )
    expect(sent).toEqual({
      message: "broken",
      transaction: "/report/[token]",
      release: "r1",
      tags: { app: "api", page: "/booking/[token]" },
      exception: {
        values: [
          { type: "TypeError", value: "Failed on /invitations/[token]", stacktrace: { frames: [{ filename: "https://app.test/report/[token]", function: "load", lineno: 3 }] } },
          { type: "Error" },
        ],
      },
    })
  })

  const secret = `/report/${TOKEN}`
  const withValue = (over) => ({ exception: { values: [{ type: "Error", value: "x", ...over }] } })
  it.each([
    ["logentry.params", { logentry: { message: "Failed %s", params: [secret] } }, { message: "Failed %s" }],
    ["mechanism.data", withValue({ mechanism: { type: "generic", handled: false, data: { url: secret } } }), withValue({ mechanism: { type: "generic", handled: false } })],
    ["fingerprint", { message: "m", fingerprint: [secret] }, { message: "m" }],
    ["nested user values", { message: "m", user: { id: "user_1", geo: { url: secret } } }, { message: "m", user: { id: "user_1" } }],
    [
      "frame vars and source lines",
      withValue({ stacktrace: { frames: [{ filename: "a.js", lineno: 1, vars: { secret }, pre_context: [secret], context_line: secret, post_context: [secret] }] } }),
      withValue({ stacktrace: { frames: [{ filename: "a.js", lineno: 1 }] } }),
    ],
    [
      "null exception values and frames",
      { exception: { values: [null, { type: "Error", value: "x", stacktrace: { frames: [null, { filename: "a.js" }] } }] } },
      withValue({ stacktrace: { frames: [{ filename: "a.js" }] } }),
    ],
    ["the ids that make a stack trace readable", { message: "m", debug_meta: { images: [null, { type: "sourcemap", code_file: "a.js", debug_id: "d1" }] } }, { message: "m", debug_meta: { images: [{ type: "sourcemap", code_file: "a.js", debug_id: "d1" }] } }],
  ])("keeps only safe parts of an error it couldn't clean: %s", (_, event, expected) => {
    expect(scrubOptions.beforeSend({ ...event, extra: broken() })).toEqual(expected)
  })

  it("still reports an error of which nothing more can be read", () => {
    const event = { event_id: "e1", level: "error", environment: "staging", release: "r1", get tags() { throw new Error("no") } }
    expect(scrubOptions.beforeSend(event)).toEqual({ event_id: "e1", level: "error", environment: "staging", release: "r1", message: "An error we couldn't clean, so its details were left out" })
  })

  it("drops a transaction it couldn't clean", () => {
    expect(scrubOptions.beforeSendTransaction({ type: "transaction", transaction: `/report/${TOKEN}`, contexts: { a: broken() } })).toBeNull()
  })

  it("keeps a span it couldn't clean, without its data", () => {
    const span = Object.freeze({ span_id: "s", trace_id: "t", start_timestamp: 1, op: "http.client", description: `GET /booking/${TOKEN}`, data: broken(), links: [broken()] })
    expect(scrubOptions.beforeSendSpan(span)).toEqual({ span_id: "s", trace_id: "t", start_timestamp: 1, op: "http.client", description: "GET /booking/[token]", data: {} })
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
