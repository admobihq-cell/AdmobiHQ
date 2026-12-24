/** Where the app must send someone from the screen they're on, or null when they may stay. */
export function authRedirect({
  signedIn,
  staff,
  section,
}: {
  signedIn: boolean
  staff: boolean
  /** The first part of the route: `(ops)`, `sign-in`, `legal`… */
  section: string | undefined
}): "/sign-in" | "/(ops)/dashboard" | "/(customer)" | null {
  // Open to anyone: you read these before signing in.
  if (section === "legal") return null
  if (!signedIn) return section === "sign-in" || section === "sign-up" ? null : "/sign-in"
  if (staff) return section === "(ops)" || section === "onboarding-replay" ? null : "/(ops)/dashboard"
  return section === "(customer)" ? null : "/(customer)"
}
