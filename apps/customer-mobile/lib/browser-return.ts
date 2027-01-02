/** Where the in-app browser hands back to the app. These are signals, not screens. */
const RETURN = /^(?:[a-z][a-z\d+.-]*:\/\/)?\/?(sso-callback|payment-return)\/?(?:[?#]|$)/i

/** `coldStart` is the screen to open when Android closed the app while the browser was up. Null for an ordinary link. */
export function browserReturn(link: string): { from: "google" | "payment"; coldStart: string } | null {
  const page = RETURN.exec(link)?.[1]?.toLowerCase()
  if (!page) return null
  if (page === "sso-callback") return { from: "google", coldStart: "/" }
  const reference = /[?&]reference=([\w-]+)/.exec(link)?.[1]
  return { from: "payment", coldStart: reference ? `/wallet/payment/${reference}` : "/billing" }
}
