import { useRouter } from "expo-router"
import type { ComponentType } from "react"
import { IconButton, Screen as Page, TabHeader } from "@workspace/mobile-ui"

import { VerificationStatus } from "@/components/profile-setup/verification-status"
import { useDriverProfile } from "@/lib/driver-profile"
import { useDriverInbox } from "@/lib/use-driver-inbox"

/** Home's Search and Updates, which an applicant needs before approval too. */
function GateHeader() {
  const router = useRouter()
  const { unreadCount } = useDriverInbox()
  return (
    <TabHeader title="Getting verified">
      <IconButton icon="search" label="Search" tone="fill" onPress={() => router.push("/search")} />
      <IconButton icon="bell" label="Updates" tone="fill" badge={unreadCount} onPress={() => router.push("/notifications")} />
    </TabHeader>
  )
}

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
          header={pushed ? undefined : <GateHeader />}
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
