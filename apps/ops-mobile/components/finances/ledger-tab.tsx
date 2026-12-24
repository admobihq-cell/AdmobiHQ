import { RangeToolbar } from "@workspace/mobile-charts"
import { Button, Text, type as typeScale, useUi } from "@workspace/mobile-ui"
import { LEDGER_FILTERS, LEDGER_KIND_LABEL, NO_LEDGER, SPEND_CATEGORY_LABELS, formatDate, formatKes, type DateRangeKey } from "@workspace/ops-contracts"
import { useEffect, useRef, useState } from "react"

import { FilterChips } from "@/components/app/filter-chips"
import { ListRow } from "@/components/app/list-row"
import { RecordList } from "@/components/app/record-list"
import { SkeletonListRows } from "@/components/app/skeleton"
import { RecordTransactionSheet } from "@/components/finances/record-transaction-sheet"
import { SkeletonStatGrid, StatCard, StatGrid } from "@/components/ui/stat-card"
import { sentence } from "@/lib/sentence"
import { useFinanceLedger, useMarkPaymentsSeen, useRecordOptions } from "@/lib/use-finance"

/** Every wallet movement in the period, newest first. Opening it marks new payments as seen. */
export function LedgerTab({ range, onRange }: { range: DateRangeKey; onRange: (range: DateRangeKey) => void }) {
  const ui = useUi()
  const ledger = useFinanceLedger(range)
  const options = useRecordOptions()
  const markSeen = useMarkPaymentsSeen()
  const [kind, setKind] = useState<string | null>(null)
  const [recording, setRecording] = useState(false)

  // Once each time the tab opens, not on every refetch. The ref also holds off the dev double-invoke.
  const stamped = useRef(false)
  useEffect(() => {
    if (stamped.current) return
    stamped.current = true
    markSeen.mutate()
  }, [])

  const data = ledger.data
  return (
    <>
      <RecordList
        source={{
          items: (data?.rows ?? []).filter((row) => !kind || row.kind === kind),
          loading: ledger.isPending,
          refreshing: ledger.isRefetching,
          error: ledger.error,
          refetch: () => void ledger.refetch(),
        }}
        header={
          <>
            <RangeToolbar value={range} onChange={onRange} />
            {data ? (
              <StatGrid>
                <StatCard label="Top-ups" value={formatKes(data.totals.topUpsKes)} note="Money in" />
                <StatCard label="Spend" value={formatKes(data.totals.spendKes)} note="Charged to campaigns" />
                <StatCard label="Refunds" value={formatKes(data.totals.refundsKes)} note="Back to wallets" />
                <StatCard label="Net" value={formatKes(data.totals.netKes)} note="Change in funds held" />
              </StatGrid>
            ) : ledger.isPending ? (
              <SkeletonStatGrid />
            ) : null}
            <Button size="medium" kind="secondary" icon="plus" label="Record a transaction" disabled={!options.data} onPress={() => setRecording(true)} />
            <FilterChips options={LEDGER_FILTERS.filter((f) => f.value !== "all").map((f) => ({ key: f.value, label: f.label }))} selected={kind} onSelect={setKind} embedded />
            {data && data.totals.count > data.rows.length ? (
              <Text style={{ ...typeScale.meta, color: ui.muted }}>{`Showing the latest ${data.rows.length} of ${data.totals.count}. The totals cover them all.`}</Text>
            ) : null}
          </>
        }
        renderRow={(row) => (
          <ListRow
            company
            initials={row.orgName}
            title={row.orgName}
            subtitle={[LEDGER_KIND_LABEL[row.kind] ?? row.kind, row.kind === "spend" ? row.campaignName : row.description].filter(Boolean).join(" · ")}
            meta={[row.reference, row.category && (SPEND_CATEGORY_LABELS[row.category as keyof typeof SPEND_CATEGORY_LABELS] ?? sentence(row.category))].filter(Boolean).join(" · ") || undefined}
            amount={`${row.amountKes > 0 ? "+" : "−"}${Math.abs(row.amountKes).toLocaleString("en-KE")}`}
            time={formatDate(row.occurredAt)}
          />
        )}
        skeleton={<SkeletonListRows lead="company" />}
        empty={{ icon: "list", title: data?.rows.length ? "None of this kind" : "No transactions yet", detail: data?.rows.length ? "Try another filter or a longer period." : NO_LEDGER }}
      />
      {options.data ? <RecordTransactionSheet visible={recording} onClose={() => setRecording(false)} options={options.data} /> : null}
    </>
  )
}
