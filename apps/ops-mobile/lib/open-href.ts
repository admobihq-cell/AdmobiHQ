import { useRouter, useSegments } from "expo-router"
import { useCallback, useEffect, useRef } from "react"

const TABS = new Set(["dashboard", "campaigns", "finances", "respond", "browse"])

/**
 * Opens a link from a notification, the attention queue or search. A link to a tab goes back to the
 * tabs and switches, rather than stacking a second copy of them on top.
 */
export function useOpenHref(): (href: string) => void {
  const router = useRouter()
  const segments: string[] = useSegments()
  // A ref, so the function stays the same: push handling starts over whenever it changes.
  const onTabs = useRef(false)
  useEffect(() => {
    onTabs.current = segments.includes("(tabs)")
  }, [segments])
  return useCallback(
    (href) => {
      const path = href.replace(/^\/\(ops\)/, "")
      const isTab = TABS.has(path.split("?")[0]!.slice(1))
      if (!isTab) router.push(`/(ops)${path}` as never)
      // Already on the tabs, `dismissTo` finds nothing to close and stays put.
      else if (onTabs.current) router.navigate(`/(ops)${path}` as never)
      else router.dismissTo(`/(ops)${path}` as never)
    },
    [router],
  )
}
