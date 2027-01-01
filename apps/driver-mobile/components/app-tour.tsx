import { useUser } from "@clerk/expo"
import AsyncStorage from "@react-native-async-storage/async-storage"
import { usePathname, useRouter, type Href } from "expo-router"
import { useCallback, type ReactNode } from "react"
import { TourProvider, useTourRecord, useAccountRestriction } from "@workspace/mobile-ui"

import { useDriverProfile } from "@/lib/driver-profile"
import { usePlatformFlags } from "@/lib/flags"
import { TOUR_CHAPTERS } from "@/lib/tour-chapters"

const TAB_PATHS = ["/", "/earnings", "/routes", "/deliveries", "/settings"]

/** Gives the shared tour this app's chapters, rules and navigation. */
export function AppTour({ children }: { children: ReactNode }) {
  const router = useRouter()
  const pathname = usePathname()
  const restricted = useAccountRestriction() !== null
  const { user } = useUser()
  const { profile } = useDriverProfile()
  const { deliveries } = usePlatformFlags()
  const { due, markDone } = useTourRecord("driver-mobile", user, AsyncStorage)
  const approved = profile?.status === "approved"

  const can = useCallback((need: string) => (need === "deliveries" ? !!deliveries : approved), [deliveries, approved])

  const open = useCallback(
    (path: string) => {
      const stacked = router.canDismiss()
      if (stacked) router.dismissAll()
      const toTab = (tab: Href) => (stacked ? router.navigate(tab) : router.replace(tab))
      if (TAB_PATHS.includes(path)) return toTab(path as Href)
      // The chapter list belongs to Account, so that's what's under it when it reopens.
      if (path === "/tour") toTab("/settings")
      router.push(path as Href)
    },
    [router],
  )

  return (
    <TourProvider
      chapters={TOUR_CHAPTERS}
      can={can}
      pathname={pathname}
      open={open}
      // Only from Home, so it never pulls someone off an SOS or a page a notification opened. Until
      // they're approved, the screens it shows aren't there yet.
      autoStart={due && !restricted && approved && pathname === "/"}
      onAutoDone={markDone}
    >
      {children}
    </TourProvider>
  )
}
