import { useAuth } from "@clerk/expo"
import { useQueryClient } from "@tanstack/react-query"
import { usePathname, useRouter } from "expo-router"
import type { ReactNode } from "react"
import type { AccountStatusDto } from "@workspace/ops-contracts"
import { isOpenPath } from "@workspace/ops-contracts/account-gate"
import { AccountNotice, AccountRestrictionProvider, AccountWall, Button, useAccountRestriction } from "@workspace/mobile-ui"

import { authedFetch, timeoutSignal } from "@/lib/campaigns-client"

/** What someone who is banned or suspended can still open. The API decides; this only spares them screens that can't load. */
const OPEN = ["/settings/support", "/billing", "/wallet", "/notifications", "/settings/notifications", "/settings/data", "/settings/account"]
/** These never depend on the account. */
const PUBLIC = ["/sign-in", "/sign-up", "/legal", "/invitations", "/feedback"]

export function AccountGate({ children }: { children: ReactNode }) {
  const { userId, getToken } = useAuth()
  const queryClient = useQueryClient()
  const readStatus = async (): Promise<AccountStatusDto> =>
    (await authedFetch(getToken, "/v1/customer/account-status", { signal: timeoutSignal(15_000) })).json()
  return (
    <AccountRestrictionProvider userId={userId} readStatus={readStatus} onLifted={() => void queryClient.invalidateQueries()}>
      <Wall>{children}</Wall>
    </AccountRestrictionProvider>
  )
}

/** Only for the person's own restriction. Members of a suspended organization can read everything, and see `OrgNotice`. */
function Wall({ children }: { children: ReactNode }) {
  const router = useRouter()
  const pathname = usePathname()
  const { signOut } = useAuth()
  const personal = useAccountRestriction()?.scope === "person"
  return (
    <AccountWall
      app="customer"
      shown={personal && !isOpenPath(pathname, [...OPEN, ...PUBLIC])}
      actions={
        <>
          <Button icon="help-circle" label="Contact support" onPress={() => router.push("/settings/support")} />
          <Button kind="secondary" label="Receipts and refunds" onPress={() => router.push("/billing")} />
          <Button kind="secondary" label="Your data" onPress={() => router.push("/settings/data")} />
          <Button kind="secondary" label="Delete your account" onPress={() => router.push("/settings/account")} />
          <Button kind="text" label="Sign out" onPress={() => void signOut()} />
        </>
      }
    >
      {children}
    </AccountWall>
  )
}

/** Why the buttons are off, while their organization is suspended. */
export function OrgNotice() {
  const router = useRouter()
  return <AccountNotice app="customer" onSupport={() => router.push("/settings/support")} />
}
