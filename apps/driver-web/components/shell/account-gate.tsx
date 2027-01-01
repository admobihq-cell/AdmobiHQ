"use client"

import Link from "next/link"
import { usePathname, useRouter } from "next/navigation"
import { useAuth } from "@clerk/nextjs"
import { useQueryClient } from "@tanstack/react-query"
import type { ReactNode } from "react"
import { isOpenPath } from "@workspace/ops-contracts/account-gate"

import { AccountRestrictedScreen, AccountRestrictionBanner, AccountRestrictionProvider, useAccountRestriction } from "@workspace/ui/components/account-restriction"
import { Button } from "@workspace/ui/components/button"
import { fetchAccountStatus } from "@/lib/driver-profile-client"

/** What someone who is banned or suspended can still open. SOS first: it must never depend on this list loading or being right. */
const OPEN = ["/sos", "/settings/support", "/earnings", "/payouts", "/notifications", "/settings/notifications", "/settings/data"]

export function AccountGateProvider({ children }: { children: ReactNode }) {
  const { userId, getToken } = useAuth()
  const queryClient = useQueryClient()
  const router = useRouter()
  return (
    <AccountRestrictionProvider
      userId={userId}
      readStatus={() => fetchAccountStatus(getToken)}
      onLifted={() => {
        void queryClient.invalidateQueries()
        // Some pages are made on the server.
        router.refresh()
      }}
    >
      {children}
    </AccountRestrictionProvider>
  )
}

export function useCanOpen(): (href: string) => boolean {
  const restricted = useAccountRestriction() !== null
  return (href) => !restricted || isOpenPath(href, OPEN)
}

/** The page, a banner above it, or the restricted screen in its place. The SOS button is outside it, so it is always there. */
export function AccountGate({ children }: { children: ReactNode }) {
  const pathname = usePathname()
  const canOpen = useCanOpen()
  const actions = (
    <>
      <Button variant="outline" asChild>
        <Link href="/settings/support">Contact support</Link>
      </Button>
      <Button variant="outline" asChild>
        <Link href="/earnings">Your payouts</Link>
      </Button>
      <Button variant="outline" asChild>
        <Link href="/settings/data">Your data</Link>
      </Button>
    </>
  )
  if (!canOpen(pathname)) {
    return (
      <AccountRestrictedScreen
        app="driver"
        actions={
          <>
            <Button variant="destructive" asChild>
              <Link href="/sos">SOS: get help now</Link>
            </Button>
            {actions}
          </>
        }
      />
    )
  }
  // Nothing comes between a driver and the SOS form.
  if (isOpenPath(pathname, ["/sos"])) return <>{children}</>
  return (
    <>
      <AccountRestrictionBanner app="driver" actions={actions} />
      {children}
    </>
  )
}
