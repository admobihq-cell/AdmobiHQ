import { SegmentTabs } from "@workspace/mobile-charts"
import { EDGE, TourTarget, useUi } from "@workspace/mobile-ui"
import type { DateRangeKey } from "@workspace/ops-contracts"
import { useLocalSearchParams, useRouter } from "expo-router"
import { useState } from "react"
import { View } from "react-native"

import { DocumentsTab } from "@/components/finances/documents-tab"
import { LedgerTab } from "@/components/finances/ledger-tab"
import { OverviewTab } from "@/components/finances/overview-tab"
import { PayoutsTab } from "@/components/finances/payouts-tab"
import { PaystackTab } from "@/components/finances/paystack-tab"
import { ToolCostsTab } from "@/components/finances/tool-costs-tab"
import { WalletsTab } from "@/components/finances/wallets-tab"
import { usePageHeader } from "@/lib/page-header"
import { useUnseenPayments } from "@/lib/use-finance"

const TABS = ["overview", "payouts", "ledger", "wallets", "documents", "paystack", "tool-costs"] as const
type MoneyTab = (typeof TABS)[number]

/**
 * Real money, from the wallet ledger, payouts, Paystack and the integrations list. The access gate
 * keeps out anyone without `finances`, so nothing here is asked for without it.
 */
export default function MoneyScreen() {
  usePageHeader("Money")
  const ui = useUi()
  const router = useRouter()
  const unseen = useUnseenPayments()
  // The address holds the tab, so a link from Needs you lands on the right one even when Money is already open.
  const params = useLocalSearchParams<{ tab?: string; record?: string }>()
  const tab: MoneyTab = TABS.find((name) => name === params.tab) ?? "overview"
  const setTab = (next: MoneyTab) => router.setParams({ tab: next, record: undefined })
  const [range, setRange] = useState<DateRangeKey>("30d")

  return (
    <View style={{ flex: 1, backgroundColor: ui.ground }}>
      <View style={{ paddingHorizontal: EDGE, paddingTop: 4 }}>
        <TourTarget id="money-tabs">
          <SegmentTabs<MoneyTab>
            value={tab}
            onChange={setTab}
            tabs={[
              { value: "overview", label: "Overview" },
              { value: "payouts", label: "Payouts" },
              { value: "ledger", label: "Ledger", badge: unseen.data },
              { value: "wallets", label: "Wallets" },
              { value: "documents", label: "Invoices" },
              { value: "paystack", label: "Paystack" },
              { value: "tool-costs", label: "Tools" },
            ]}
          />
        </TourTarget>
      </View>
      {tab === "overview" ? <OverviewTab range={range} onRange={setRange} onOpen={setTab} /> : null}
      {tab === "payouts" ? <PayoutsTab /> : null}
      {tab === "ledger" ? <LedgerTab range={range} onRange={setRange} record={params.record === "1"} onRecordClosed={() => router.setParams({ record: undefined })} /> : null}
      {tab === "wallets" ? <WalletsTab /> : null}
      {tab === "documents" ? <DocumentsTab /> : null}
      {tab === "paystack" ? <PaystackTab range={range} onRange={setRange} /> : null}
      {tab === "tool-costs" ? <ToolCostsTab /> : null}
    </View>
  )
}
