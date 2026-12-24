import type { Href, Router } from "expo-router"

/** Leaves whatever is pushed over the tabs. Replacing instead would stack a second copy of them. */
export function goToTab(router: Router, href: Href) {
  if (!router.canDismiss()) return router.replace(href)
  router.dismissAll()
  router.navigate(href)
}
