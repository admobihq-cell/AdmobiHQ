import { EmptyState, LoadError, useUi } from "@workspace/mobile-ui"
import { opsAllows, opsScreenRule } from "@workspace/ops-contracts"
import { useRouter } from "expo-router"
import type { ReactNode } from "react"
import { View } from "react-native"

import { SkeletonListRows } from "@/components/app/skeleton"
import { formatOpsError } from "@/lib/format-error"
import { API_URL, useOpsAccess } from "@/lib/ops-client"

/**
 * Wraps every screen in the app. A screen this person may not open is never mounted, so it never asks
 * the API for anything: a link in an old notification lands here instead.
 */
export function AccessGate({ route, needsRole = false, children }: { route: string; /** Every tab: what it holds depends on the role, even without a rule of its own. */ needsRole?: boolean; children: ReactNode }) {
  const ui = useUi()
  const router = useRouter()
  const { role, permissions, loading, error, retry } = useOpsAccess()
  const rule = opsScreenRule(route)

  const unknown = needsRole && Boolean(error)
  if (!unknown && (!rule || opsAllows({ role, permissions }, rule))) return <>{children}</>
  // Only on the first launch after signing in: the role is kept on the phone after that.
  if (loading) {
    return (
      <View style={{ flex: 1, backgroundColor: ui.ground, padding: 20 }}>
        <SkeletonListRows count={6} lines={2} />
      </View>
    )
  }
  if (error) {
    return (
      <View style={{ flex: 1, backgroundColor: ui.ground, justifyContent: "center", padding: 20 }}>
        <LoadError
          message={formatOpsError(error, API_URL)}
          note={route === "respond" ? "SOS reports didn't load, so someone may be waiting." : undefined}
          onRetry={retry}
        />
      </View>
    )
  }
  return (
    <View style={{ flex: 1, backgroundColor: ui.ground, justifyContent: "center" }}>
      <EmptyState
        icon="lock"
        title="You can't open this"
        detail="Your role doesn't include it. An admin can change that under Team."
        action={{ label: "Go to Overview", onPress: () => router.dismissTo("/(ops)/dashboard") }}
      />
    </View>
  )
}
