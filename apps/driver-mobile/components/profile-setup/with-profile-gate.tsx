import type { ComponentType } from "react"
import { Screen as Page, TabHeader } from "@workspace/mobile-ui"

import { VerificationStatus } from "@/components/profile-setup/verification-status"
import { useDriverProfile } from "@/lib/driver-profile"

/**
 * Shows how to get verified in place of a screen until the driver is approved. Account always opens.
 * `Loading` is that screen's own placeholder. A `pushed` screen already has a header from the stack.
 */
export function withProfileGate<P extends object>(Screen: ComponentType<P>, Loading: ComponentType, { pushed = false } = {}) {
  return function GatedScreen(props: P) {
    const { profile, loading, refetch, refreshing } = useDriverProfile()
    if (loading) return <Loading />
    if (profile && profile.status !== "approved") {
      return (
        <Page
          header={pushed ? undefined : <TabHeader title="Getting verified" />}
          refreshing={refreshing}
          onRefresh={() => void refetch()}
        >
          <VerificationStatus profile={profile} />
        </Page>
      )
    }
    return <Screen {...props} />
  }
}
