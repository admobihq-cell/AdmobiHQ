"use client"

import Link from "next/link"
import { usePathname } from "next/navigation"
import { useAuth } from "@clerk/nextjs"
import { useQueryClient } from "@tanstack/react-query"
import type { ReactNode } from "react"
import { isOpenPath } from "@workspace/ops-contracts/account-gate"

import { AccountRestrictedScreen, AccountRestrictionBanner, AccountRestrictionProvider, useAccountRestriction } from "@workspace/ui/components/account-restriction"
import { Button } from "@workspace/ui/components/button"
import { fetchAccountStatus } from "@/lib/account-status-client"

/** What someone who is banned or suspended can still open. The API decides; this only spares them pages that can't load. */
const OPEN = ["/settings/support", "/billing", "/notifications", "/settings/notifications", "/settings/data", "/settings/account"]

export function AccountGateProvider({ children }: { children: ReactNode }) {
  const { userId, getToken } = useAuth()
  const queryClient = useQueryClient()
  return (
    <AccountRestrictionProvider userId={userId} readStatus={() => fetchAccountStatus(getToken)} onLifted={() => void queryClient.invalidateQueries()}>
      {children}
    </AccountRestrictionProvider>
  )
}

/** Which pages to offer while the person themselves is restricted. */
export function useCanOpen(): (href: string) => boolean {
  const personal = useAccountRestriction()?.scope === "person"
  return (href) => !personal || isOpenPath(href, OPEN)
}

/** The page, a banner above it, or the restricted screen in its place. Members of a suspended organization can read everything. */
export function AccountGate({ children }: { children: ReactNode }) {
  const pathname = usePathname()
  const notice = useAccountRestriction()
  const canOpen = useCanOpen()
  const personal = notice?.scope === "person"
  const actions = (
    <>
      <Button variant="outline" asChild>
        <Link href="/settings/support">Contact support</Link>
      </Button>
      {personal ? (
        <>
          <Button variant="outline" asChild>
            <Link href="/billing">Receipts and refunds</Link>
          </Button>
          <Button variant="outline" asChild>
            <Link href="/settings/data">Your data</Link>
          </Button>
        </>
      ) : null}
    </>
  )
  if (!canOpen(pathname)) return <AccountRestrictedScreen app="customer" actions={actions} />
  return (
    <>
      <AccountRestrictionBanner app="customer" actions={actions} />
      {children}
    </>
  )
}
