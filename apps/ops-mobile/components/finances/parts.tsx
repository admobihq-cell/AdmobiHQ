import { EDGE, usePull, useUi } from "@workspace/mobile-ui"
import type { ReactNode } from "react"
import { RefreshControl, ScrollView } from "react-native"
import { useIsFetching } from "@tanstack/react-query"

import { financeKeys, useRefreshFinance } from "@/lib/use-finance"

/** A scrolling Money tab that refreshes every figure on a pull. */
export function MoneyScroll({ children }: { children: ReactNode }) {
  const ui = useUi()
  const refresh = useRefreshFinance()
  const fetching = useIsFetching({ queryKey: financeKeys.all }) > 0
  const pull = usePull(fetching, () => void refresh())
  return (
    <ScrollView
      style={{ flex: 1, backgroundColor: ui.ground }}
      contentContainerStyle={{ paddingHorizontal: EDGE, paddingTop: 12, paddingBottom: 28, gap: 12 }}
      showsVerticalScrollIndicator={false}
      refreshControl={<RefreshControl {...pull} tintColor={ui.muted} colors={[ui.ink]} />}
    >
      {children}
    </ScrollView>
  )
}
