/** The customer-web pages that open from a link in an email, without signing in. The token is the credential. */
const PUBLIC_LINK_PAGES = ["report", "feedback", "unsubscribe"] as const
export type PublicLinkPage = (typeof PUBLIC_LINK_PAGES)[number]

const PUBLIC_LINK_PATH = new RegExp(`^/(?:${PUBLIC_LINK_PAGES.join("|")})/[^/\\s]+$`)

/** Exactly `/report/<token>`, `/feedback/<token>` and `/unsubscribe/<token>`. Used by the sign-in check, so nothing looser. */
export const isPublicLinkPath = (pathname: string): boolean => PUBLIC_LINK_PATH.test(pathname)

export type PublicLinkProblem = { title: string; body: string; /** Trying again could help. */ retry: boolean }

const DEAD_LINK: Record<PublicLinkPage, string> = {
  report: "Ask whoever sent it to you for a new one.",
  feedback: "You can still email us. We'd like to hear how it went.",
  unsubscribe: "You can choose your emails in the Admobi app, in Settings.",
}

/** Why a page can't show what its link is for. Unknown, expired and cancelled links all read the same. */
export function publicLinkProblem(page: PublicLinkPage, status: number | undefined): PublicLinkProblem {
  if (status === 404) return { title: "This link doesn't work any more", body: DEAD_LINK[page], retry: false }
  if (status === 429) return { title: "Too many tries", body: "Wait a minute, then try again.", retry: true }
  return {
    title: "We can't open this right now",
    body: "The link may still be fine. Check your connection and try again in a few minutes.",
    retry: true,
  }
}

export const FEEDBACK_SCORES = [
  { score: 1, label: "Very bad" },
  { score: 2, label: "Bad" },
  { score: 3, label: "Okay" },
  { score: 4, label: "Good" },
  { score: 5, label: "Very good" },
] as const

/** `checked`: the link was read again after the failure, and it has no answer yet. */
export function feedbackProblem(status: number | undefined, message: string, checked: boolean): string {
  if (status === 429) return "Too many tries. Wait a minute, then send it again."
  if (status !== undefined && status < 500) return message
  return checked
    ? "Your answer didn't arrive. Please send it again."
    : "We don't know if your answer arrived. Please send it again. We only keep one answer."
}
