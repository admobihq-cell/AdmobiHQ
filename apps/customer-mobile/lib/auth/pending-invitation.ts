/** An invitation opened before signing in, so signing in comes back to it. Kept in memory only. */
let pending: string | null = null

export function rememberInvitation(token: string): void {
  pending = token
}

/** Where to go once signed in. Uses the invitation up. */
export function takeSignedInRoute(): `/invitations/${string}` | "/(tabs)" {
  const token = pending
  pending = null
  return token ? `/invitations/${encodeURIComponent(token)}` : "/(tabs)"
}
