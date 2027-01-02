/** Google hands back to the app with this link. It's a signal, not a screen. */
const GOOGLE_RETURN = /^(?:[a-z][a-z\d+.-]*:\/\/)?\/?sso-callback\/?(?:[?#]|$)/i

/** Every link that opens the app passes here before the router sees it. It may not throw. */
export function redirectSystemPath({ path, initial }: { path: string; initial: boolean }): string {
  if (!GOOGLE_RETURN.test(path)) return path
  // The sign-in screen is still there and takes it from here. Empty means: go nowhere.
  return initial ? "/" : ""
}
