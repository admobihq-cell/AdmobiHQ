import { useRouter } from "expo-router"
import { useState } from "react"
import { Screen, StackHeader, TourList } from "@workspace/mobile-ui"

import { OnboardingScreen } from "@/components/onboarding/onboarding-screen"
import { SearchField } from "@/components/ui/search-field"
import { useDriverProfile } from "@/lib/driver-profile"

/** Every chapter of the product tour, to play whenever. Opened from Account. */
export default function TourScreen() {
  const router = useRouter()
  // Most chapters are for approved drivers, so the list waits to know.
  const { loading } = useDriverProfile()
  const [intro, setIntro] = useState(false)

  if (intro) return <OnboardingScreen onDone={() => setIntro(false)} />

  return (
    <Screen
      header={
        <StackHeader title="Product tour" onBack={() => (router.canGoBack() ? router.back() : router.replace("/settings"))} />
      }
    >
      <TourList
        loading={loading}
        searchField={(value, onChange) => (
          <SearchField value={value} onChange={onChange} placeholder="What do you want to do?" label="Search the tour" />
        )}
        onIntro={() => setIntro(true)}
        help={{ label: "Ask the Admobi team", onPress: () => router.push("/settings/support") }}
      />
    </Screen>
  )
}
