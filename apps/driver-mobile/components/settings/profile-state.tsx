import type { ReactNode } from "react"
import { View } from "react-native"
import { Card, LoadError, Screen } from "@workspace/mobile-ui"
import type { DriverProfileDto } from "@workspace/ops-contracts"

import { SkeletonListRows } from "@/components/app/skeleton"
import { useDriverProfile } from "@/lib/driver-profile"

/** A screen about the driver's own profile, with its loading and failed states. */
export function ProfileState({ children }: { children: (profile: DriverProfileDto) => ReactNode }) {
  const { profile, error, refetch, refreshing } = useDriverProfile()
  return (
    <Screen refreshing={refreshing} onRefresh={() => void refetch()}>
      {profile ? (
        <>
          {children(profile)}
          {/* Room to scroll the last button clear of SOS. */}
          <View style={{ height: 60 }} />
        </>
      ) : error ? (
        <LoadError message="We couldn't load your details. Check your connection and try again." onRetry={() => void refetch()} />
      ) : (
        <Card flush>
          <SkeletonListRows count={4} />
        </Card>
      )}
    </Screen>
  )
}
