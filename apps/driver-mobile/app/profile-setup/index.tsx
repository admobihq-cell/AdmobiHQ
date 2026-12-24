import { Redirect, useRouter } from "expo-router"
import { Card, LoadError, Screen, StackHeader } from "@workspace/mobile-ui"

import { SkeletonListRows } from "@/components/app/skeleton"
import { canEditProfile, nextProfileSetupStep, useDriverProfile } from "@/lib/driver-profile"

export default function ProfileSetupIndex() {
  const router = useRouter()
  const { profile, error, refetch } = useDriverProfile()
  if (profile) return <Redirect href={(canEditProfile(profile) ? nextProfileSetupStep(profile) : "/settings/account") as never} />
  return (
    <Screen
      header={
        <StackHeader
          title="Getting verified"
          onBack={() => (router.canGoBack() ? router.back() : router.replace("/settings"))}
        />
      }
    >
      {error ? (
        <LoadError message="We couldn't load your application. Check your connection and try again." onRetry={() => void refetch()} />
      ) : (
        <Card flush>
          <SkeletonListRows count={4} />
        </Card>
      )}
    </Screen>
  )
}
