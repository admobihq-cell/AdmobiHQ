import { isPublicLinkPath } from "@workspace/ops-contracts/public-links"

/**
 * Opens a message's link. The pages that open without signing in get a full page load, so nothing that records this
 * session follows a link that is its own password.
 */
export function openLink(href: string, push: (href: string) => void): void {
  if (isPublicLinkPath(href)) window.location.assign(href)
  else push(href)
}
