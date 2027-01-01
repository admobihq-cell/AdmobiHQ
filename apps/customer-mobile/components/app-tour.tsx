import { useUser } from "@clerk/expo"
import AsyncStorage from "@react-native-async-storage/async-storage"
import { usePathname, useRouter, type Href } from "expo-router"
import { useCallback, type ReactNode } from "react"
import { TourProvider, useTourRecord, useAccountRestriction } from "@workspace/mobile-ui"
import { orgCan, type AdvertiserPermission } from "@workspace/ops-contracts"

import { goToTab } from "@/lib/navigation"
import { TOUR_CHAPTERS } from "@/lib/tour-chapters"
import { useOrg } from "@/lib/use-org"

const TAB_PATHS = ["/", "/campaigns", "/billing", "/settings"]

/** Shown before someone has signed in, or joined the organization they were invited to. */
const OUTSIDE = /^\/(sign-in|sign-up|invitations|legal)(\/|$)/

/** Gives the shared tour this app's chapters, permissions and navigation. */
export function AppTour({ children }: { children: ReactNode }) {
  const router = useRouter()
  const pathname = usePathname()
  const restricted = useAccountRestriction() !== null
  const { user } = useUser()
  const { data: org } = useOrg({ enabled: !OUTSIDE.test(pathname) })
  const { due, markDone } = useTourRecord("customer-mobile", user, AsyncStorage)

  const can = useCallback((permission: string) => orgCan(org, permission as AdvertiserPermission), [org])

  const open = useCallback(
    (path: string) => {
      if (TAB_PATHS.includes(path)) return goToTab(router, path as Href)
      // The chapter list belongs to Account, so that's what's under it when it reopens.
      if (path === "/tour") goToTab(router, "/settings")
      else if (router.canDismiss()) router.dismissAll()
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
      // Only from Home, so it never pulls someone off a page a notification opened. It waits for the
      // organization because that decides which steps they get.
      autoStart={due && !restricted && !!org && pathname === "/"}
      onAutoDone={markDone}
    >
      {children}
    </TourProvider>
  )
}
