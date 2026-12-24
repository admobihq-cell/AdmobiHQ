export const EXPO_PUBLIC_API_URL =
  process.env.EXPO_PUBLIC_API_URL?.trim() || undefined

export const EXPO_PUBLIC_APP_URL =
  process.env.EXPO_PUBLIC_APP_URL?.trim() || undefined

export const EXPO_PUBLIC_WEB_URL =
  process.env.EXPO_PUBLIC_WEB_URL?.trim() || undefined

export const CLERK_PUBLISHABLE_KEY =
  process.env.EXPO_PUBLIC_CLERK_PUBLISHABLE_KEY?.trim() || undefined

/**
 * Dev builds only: skips sign-in on the web build so screens can be looked at with a stubbed API.
 * It opens nothing real, since every request still goes out without a session.
 */
export const DESIGN_PREVIEW = __DEV__ && process.env.EXPO_PUBLIC_DESIGN_PREVIEW === "1"
