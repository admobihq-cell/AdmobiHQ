import { Screen, TourList } from "@workspace/mobile-ui"
import { useRouter } from "expo-router"

import { SearchBox } from "@/components/ui/search-box"
import { useOpsAccess } from "@/lib/ops-client"
import { usePageHeader } from "@/lib/page-header"

/** Every chapter of the product tour, to play whenever. Opened from Account. */
export default function TourScreen() {
  usePageHeader("Product tour")
  const router = useRouter()
  // Which chapters they get depends on their role, so the list waits for it.
  const { loading } = useOpsAccess()
  return (
    <Screen>
      <TourList
        loading={loading}
        searchField={(value, onChange) => <SearchBox value={value} onChange={onChange} placeholder="What do you want to do?" />}
        onIntro={() => router.push("/onboarding-replay")}
      />
    </Screen>
  )
}
