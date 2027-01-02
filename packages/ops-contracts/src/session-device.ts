/** What the sign-in service knows about where someone is signed in. */
export type SessionActivity = { browserName?: string; deviceType?: string; isMobile?: boolean; city?: string; country?: string }

/** Our phone apps show up under the name of the networking library they use, which means nothing to anyone. */
const PHONE_APP = [
  [/okhttp/i, "Admobi app · Android"],
  [/cfnetwork|darwin/i, "Admobi app · iPhone"],
] as const

export function sessionDevice(activity: SessionActivity | null | undefined): string {
  const browser = activity?.browserName
  const app = PHONE_APP.find(([library]) => browser && library.test(browser))
  if (app) return app[1]
  if (browser) return `${browser} · ${activity.isMobile ? "Mobile" : "Desktop"}`
  if (activity?.isMobile) return "Mobile app"
  return activity?.deviceType || "Unknown device"
}
