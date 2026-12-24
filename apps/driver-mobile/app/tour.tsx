import { useRouter } from "expo-router"

import { OnboardingScreen } from "@/components/onboarding/onboarding-screen"

/** The first-run introduction again, from Account. */
export default function TourScreen() {
  const router = useRouter()
  return <OnboardingScreen onDone={() => (router.canGoBack() ? router.back() : router.replace("/settings"))} />
}
