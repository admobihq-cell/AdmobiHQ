import { EmptyState, useUi } from "@workspace/mobile-ui"
import { opsAllows, opsScreenRule } from "@workspace/ops-contracts"
import { useRouter } from "expo-router"
import type { ReactNode } from "react"
import { View } from "react-native"

import { useOpsAccess } from "@/lib/ops-client"

/**
 * Wraps every screen in the app. A screen this person may not open is never mounted, so it never asks
 * the API for anything: a link in an old notification lands here instead.
 */
export function AccessGate({ route, children }: { route: string; children: ReactNode }) {
  const ui = useUi()
  const router = useRouter()
  const { role, permissions, loading } = useOpsAccess()
  const rule = opsScreenRule(route)

  if (!rule || opsAllows({ role, permissions }, rule)) return <>{children}</>
  return (
    <View style={{ flex: 1, backgroundColor: ui.ground, justifyContent: "center" }}>
      {loading ? null : (
        <EmptyState
          icon="lock"
          title="You can't open this"
          detail="Your role doesn't include it. An admin can change that under Team."
          action={{ label: "Go to Overview", onPress: () => router.dismissTo("/(ops)/dashboard") }}
        />
      )}
    </View>
  )
}
