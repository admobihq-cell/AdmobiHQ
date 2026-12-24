import { useRouter } from "expo-router"
import { useCallback } from "react"

const TABS = new Set(["dashboard", "campaigns", "finances", "respond", "browse"])

/**
 * Opens a link from a notification, the attention queue or search. A link to a tab goes back to the
 * tabs and switches, rather than stacking a second copy of them on top.
 */
export function useOpenHref(): (href: string) => void {
  const router = useRouter()
  return useCallback(
    (href) => {
      const path = href.replace(/^\/\(ops\)/, "")
      const isTab = TABS.has(path.split("?")[0]!.slice(1))
      if (isTab) router.dismissTo(`/(ops)${path}` as never)
      else router.push(`/(ops)${path}` as never)
    },
    [router],
  )
}
