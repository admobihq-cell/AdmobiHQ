import { useRouter } from "expo-router"
import { useState } from "react"
import { Screen, StackHeader, TourList } from "@workspace/mobile-ui"

import { OnboardingScreen } from "@/components/onboarding/onboarding-screen"
import { SearchField } from "@/components/ui/search-field"
import { useOrgPermissions } from "@/lib/use-org"

/** Every chapter of the product tour, to play whenever. Opened from Account. */
export default function TourScreen() {
  const router = useRouter()
  // Which chapters they get depends on their role, so the list waits for it.
  const { isLoading, failed } = useOrgPermissions()
  const [intro, setIntro] = useState(false)

  if (intro) return <OnboardingScreen onDone={() => setIntro(false)} />

  return (
    <Screen
      header={
        <StackHeader title="Product tour" onBack={() => (router.canGoBack() ? router.back() : router.replace("/settings"))} />
      }
    >
      <TourList
        loading={isLoading && !failed}
        searchField={(value, onChange) => (
          <SearchField value={value} onChange={onChange} placeholder="What do you want to do?" label="Search the tour" />
        )}
        onIntro={() => setIntro(true)}
        help={{ label: "Help and support", onPress: () => router.push("/settings/support") }}
      />
    </Screen>
  )
}
