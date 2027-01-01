import { initClientSentry, onRouterTransitionStart as sentryTransition } from "@workspace/sentry-config/client"
import { isPublicLinkPath } from "@workspace/ops-contracts/public-links"

// Error reports and replays carry the address, and on these pages the address is the secret.
if (!isPublicLinkPath(window.location.pathname)) {
  initClientSentry({ appName: "customer-web", enableSessionReplay: true, requireConsent: true })
}

export const onRouterTransitionStart: typeof sentryTransition = (href, type) => {
  if (!isPublicLinkPath(new URL(href, window.location.origin).pathname)) sentryTransition(href, type)
}
