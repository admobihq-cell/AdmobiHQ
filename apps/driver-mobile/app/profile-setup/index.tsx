import { Redirect, useRouter } from "expo-router"
import { Card, LoadError, Screen, SkeletonFields, StackHeader } from "@workspace/mobile-ui"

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
        <SkeletonFields count={4} />
      )}
    </Screen>
  )
}
