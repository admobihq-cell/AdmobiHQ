import { useUser } from "@clerk/clerk-expo"
import AsyncStorage from "@react-native-async-storage/async-storage"
import { TourProvider, useTourRecord } from "@workspace/mobile-ui"
import { opsAllows, opsScreenRule } from "@workspace/ops-contracts"
import { usePathname, useRouter } from "expo-router"
import { useCallback, type ReactNode } from "react"

import { useOpenHref } from "@/lib/open-href"
import { useOpsAccess } from "@/lib/ops-client"
import { TOUR_CHAPTERS } from "@/lib/tour-chapters"

const TABS = ["/dashboard", "/campaigns", "/finances", "/respond", "/browse"]

/** Gives the shared tour this app's chapters, access rules and navigation. */
export function AppTour({ children }: { children: ReactNode }) {
  const router = useRouter()
  const openHref = useOpenHref()
  const pathname = usePathname()
  const { user } = useUser()
  const { role, permissions } = useOpsAccess()
  const { due, markDone } = useTourRecord("ops-mobile", user, AsyncStorage)

  // The same rules AccessGate uses, so a step never opens on "You can't open this".
  const can = useCallback((screen: string) => opsAllows({ role, permissions }, opsScreenRule(screen)), [role, permissions])

  const open = useCallback(
    (path: string) => {
      // Money remembers its view, and opening the Ledger marks payments as seen for the whole team.
      if (path === "/finances") return openHref("/finances?tab=overview")
      if (TABS.includes(path)) return openHref(path)
      if (router.canDismiss()) router.dismissAll()
      // The chapter list belongs to Account, so that's what's under it when it reopens.
      if (path === "/tour") router.push("/(ops)/profile")
      router.push(`/(ops)${path}` as never)
    },
    [router, openHref],
  )

  return (
    <TourProvider
      chapters={TOUR_CHAPTERS}
      can={can}
      pathname={pathname}
      open={open}
      // Only from Overview, so it never pulls someone off an SOS. A role that didn't load looks like
      // one with no permissions, and would get, and be done with, a tour of almost nothing.
      autoStart={due && (role === "admin" || permissions.length > 0) && pathname === "/dashboard"}
      onAutoDone={markDone}
    >
      {children}
    </TourProvider>
  )
}
