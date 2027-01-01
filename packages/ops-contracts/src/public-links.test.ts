import { describe, expect, it } from "vitest"

import { feedbackProblem, isPublicLinkPath, publicLinkProblem } from "./public-links"

describe("isPublicLinkPath", () => {
  it.each(["/report/abc", "/feedback/abc_-1", "/unsubscribe/a.b.c"])("opens %s", (path) => {
    expect(isPublicLinkPath(path)).toBe(true)
  })

  it.each([
    "/", "/report", "/report/", "/reports", "/reports/campaigns/7", "/reports/abc", "/reporting/abc", "/report-settings",
    "/report/abc/pdf", "/report/abc/", "/report//abc", "//report/abc", "/a/report/abc", "/Report/abc", "/REPORT/abc", "/feedback", "/feedbacks/abc",
    "/feedback/abc/edit", "/unsubscribe", "/unsubscribed/abc", "/settings/notifications", "/settings/report/abc", "report/abc",
    "/report\n/abc", "/report/abc\n/settings",
  ])("keeps %j behind sign-in", (path) => {
    expect(isPublicLinkPath(path)).toBe(false)
  })
})

describe("publicLinkProblem", () => {
  it("says the same for every dead link", () => {
    expect(publicLinkProblem("report", 404).title).toBe("This link doesn't work any more")
    expect(publicLinkProblem("feedback", 404).title).toBe(publicLinkProblem("unsubscribe", 404).title)
    expect(publicLinkProblem("report", 404).retry).toBe(false)
  })

  it("tells too many requests and a server problem apart from a dead link", () => {
    expect(publicLinkProblem("report", 429)).toMatchObject({ title: "Too many tries", retry: true })
    for (const status of [500, 503, undefined]) {
      const problem = publicLinkProblem("report", status)
      expect(problem.retry).toBe(true)
      expect(problem.title).not.toMatch(/link doesn't work/)
      expect(problem.body).toMatch(/link may still be fine/)
    }
  })
})

describe("feedbackProblem", () => {
  it("never tells them an answer is lost when we can't know", () => {
    expect(feedbackProblem(undefined, "", false)).toMatch(/don't know/)
    expect(feedbackProblem(500, "", false)).toMatch(/one answer/)
    expect(feedbackProblem(503, "", true)).toBe("Your answer didn't arrive. Please send it again.")
  })
  it("asks them to wait after too many tries, and passes on a refusal", () => {
    expect(feedbackProblem(429, "x", true)).toMatch(/Wait a minute/)
    expect(feedbackProblem(409, "This can't be changed right now.", true)).toBe("This can't be changed right now.")
  })
})
