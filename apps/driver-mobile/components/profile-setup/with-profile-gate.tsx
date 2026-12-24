import type { ComponentType } from "react"
import { Card, Screen as Page, TabHeader } from "@workspace/mobile-ui"

import { SkeletonListRows } from "@/components/app/skeleton"
import { VerificationStatus } from "@/components/profile-setup/verification-status"
import { useDriverProfile } from "@/lib/driver-profile"

/** Shows how to get verified in place of a tab until the driver is approved. Account always opens. */
export function withProfileGate<P extends object>(Screen: ComponentType<P>) {
  return function GatedScreen(props: P) {
    const { profile, loading, refetch, refreshing } = useDriverProfile()
    if (loading) {
      return (
        <Page header={<TabHeader title="Admobi Driver" />}>
          <Card flush>
            <SkeletonListRows count={5} />
          </Card>
        </Page>
      )
    }
    if (profile && profile.status !== "approved") {
      return (
        <Page header={<TabHeader title="Getting verified" />} refreshing={refreshing} onRefresh={() => void refetch()}>
          <VerificationStatus profile={profile} />
        </Page>
      )
    }
    return <Screen {...props} />
  }
}
