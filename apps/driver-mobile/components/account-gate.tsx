import { useAuth } from "@clerk/expo"
import { useQueryClient } from "@tanstack/react-query"
import { usePathname, useRouter } from "expo-router"
import type { ReactNode } from "react"
import { View } from "react-native"
import type { AccountStatusDto } from "@workspace/ops-contracts"
import { isOpenPath } from "@workspace/ops-contracts/account-gate"
import { AccountRestrictionProvider, AccountWall, Button, Card, Row, useAccountRestriction } from "@workspace/mobile-ui"

import { authedFetch } from "@/lib/driver-profile"

/** What someone who is banned or suspended can still open. SOS first: it must never depend on anything here. */
export const RESTRICTED_OPEN = ["/sos", "/settings/support", "/earnings", "/payouts", "/notifications", "/settings/preferences", "/settings/data"]
const PUBLIC = ["/sign-in", "/sign-up", "/legal"]

export function AccountGate({ children }: { children: ReactNode }) {
  const { userId, getToken } = useAuth()
  const queryClient = useQueryClient()
  const readStatus = async (): Promise<AccountStatusDto> => {
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), 15_000)
    try {
      return await (await authedFetch(getToken, "/v1/driver/account-status", { signal: controller.signal })).json()
    } finally {
      clearTimeout(timer)
    }
  }
  return (
    <AccountRestrictionProvider userId={userId} readStatus={readStatus} onLifted={() => void queryClient.invalidateQueries()}>
      <Wall>{children}</Wall>
    </AccountRestrictionProvider>
  )
}

function Wall({ children }: { children: ReactNode }) {
  const router = useRouter()
  const pathname = usePathname()
  const { signOut } = useAuth()
  return (
    <AccountWall
      app="driver"
      shown={!isOpenPath(pathname, [...RESTRICTED_OPEN, ...PUBLIC])}
      // The round SOS button is under the wall, so it has its own, above everything else.
      lead={
        <Button
          kind="danger"
          icon="alert-triangle"
          label="SOS: get help now"
          accessibilityHint="Opens the SOS form. Nothing is sent until you choose what happened."
          onPress={() => router.push("/sos")}
        />
      }
      actions={
        <>
          <Button icon="help-circle" label="Contact support" onPress={() => router.push("/settings/support")} />
          <Button kind="secondary" label="Your payouts" onPress={() => router.push("/payouts")} />
          <Button kind="secondary" label="Your data and account deletion" onPress={() => router.push("/settings/data")} />
          <View style={{ flexDirection: "row", gap: 10 }}>
            <Button kind="secondary" size="medium" label="Updates" onPress={() => router.push("/notifications")} style={{ flex: 1 }} />
            <Button
              kind="secondary"
              size="medium"
              label="Messages"
              accessibilityHint="Choose which messages Admobi sends you"
              onPress={() => router.push("/settings/preferences")}
              style={{ flex: 1 }}
            />
          </View>
          <Button kind="text" label="Sign out" onPress={() => void signOut()} />
        </>
      }
    >
      {children}
    </AccountWall>
  )
}

/** For the open screens where the round SOS button would cover a form. */
export function SosWhileRestricted() {
  const router = useRouter()
  if (!useAccountRestriction()) return null
  return (
    <Card flush>
      <Row icon="alert-triangle" tone="bad" title="Get help now (SOS)" detail="Accident, breakdown or danger" onPress={() => router.push("/sos")} />
    </Card>
  )
}
