import { EDGE } from "@workspace/mobile-ui"
import type { ReactNode } from "react"
import { RefreshControl, ScrollView } from "react-native"
import { useUi } from "@workspace/mobile-ui"
import { useIsFetching } from "@tanstack/react-query"

import { financeKeys, useRefreshFinance } from "@/lib/use-finance"

/** A scrolling Money tab that refreshes every figure on a pull. */
export function MoneyScroll({ children }: { children: ReactNode }) {
  const ui = useUi()
  const refresh = useRefreshFinance()
  const fetching = useIsFetching({ queryKey: financeKeys.all }) > 0
  return (
    <ScrollView
      style={{ flex: 1, backgroundColor: ui.ground }}
      contentContainerStyle={{ paddingHorizontal: EDGE, paddingTop: 12, paddingBottom: 28, gap: 12 }}
      showsVerticalScrollIndicator={false}
      refreshControl={<RefreshControl refreshing={fetching} onRefresh={() => void refresh()} tintColor={ui.muted} colors={[ui.ink]} />}
    >
      {children}
    </ScrollView>
  )
}
