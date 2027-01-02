import { WALLET_FILTERS, WALLET_STATUS_VIEW, formatDate, formatKes, type WalletStatus } from "@workspace/ops-contracts"
import { useRouter } from "expo-router"
import { useMemo, useState } from "react"

import { useHideAmounts } from "@workspace/mobile-ui"
import { FilterMenus } from "@/components/app/filter-menus"
import { ListRow } from "@/components/app/list-row"
import { RecordList } from "@/components/app/record-list"
import { SkeletonListRows } from "@/components/app/skeleton"
import type { StatusChipVariant } from "@/components/app/status-chip"
import { SkeletonStatGrid, StatCard, StatGrid } from "@/components/ui/stat-card"
import { useCan } from "@/lib/ops-client"
import { useFinanceWallets } from "@/lib/use-finance"

const VARIANT: Record<WalletStatus, StatusChipVariant> = { short: "attention", healthy: "success", inactive: "muted" }

/** One row per advertiser with a wallet, the least able to cover what they booked first. */
export function WalletsTab() {
  const { hideAll } = useHideAmounts()
  const router = useRouter()
  const can = useCan()
  const wallets = useFinanceWallets()
  const [status, setStatus] = useState<string | null>(null)
  const all = wallets.data
  const items = useMemo(
    () => (all ?? []).filter((w) => !status || w.status === status).sort((a, b) => a.availableKes - b.availableKes).map((w) => ({ ...w, id: w.orgId })),
    [all, status],
  )
  return (
    <RecordList
      source={{ items, loading: wallets.isPending, refreshing: wallets.isRefetching, error: wallets.error, refetch: () => void wallets.refetch() }}
      header={
        <>
          {all ? (
            <StatGrid>
              <StatCard tone="money" label="Funds held" value={formatKes(all.reduce((sum, w) => sum + w.balanceKes, 0))} note={`${all.length} wallets`} />
              <StatCard label="Short of funds" value={all.filter((w) => w.status === "short").length} note="Booked more than they hold" />
            </StatGrid>
          ) : wallets.isPending ? (
            <SkeletonStatGrid count={2} />
          ) : null}
          <FilterMenus menus={[{ label: "Status", options: WALLET_FILTERS.filter((f) => f.value !== "all"), value: status, onChange: setStatus }]} />
        </>
      }
      renderRow={(w) => (
        <ListRow
          company
          initials={w.orgName}
          title={w.orgName}
          subtitle={`${hideAll(w.balanceKes.toLocaleString("en-KE"))} held, ${hideAll(w.committedKes.toLocaleString("en-KE"))} booked`}
          subtitleLines={2}
          meta={w.lastTopUpOn ? `Topped up ${formatDate(w.lastTopUpOn)}` : "Never topped up"}
          time={w.runwayDays === null ? undefined : `Lasts ${w.runwayDays} day${w.runwayDays === 1 ? "" : "s"}`}
          amount={formatKes(w.availableKes)}
          statusLabel={WALLET_STATUS_VIEW[w.status].label}
          statusVariant={VARIANT[w.status]}
          showChevron={false}
          onPress={can(["campaigns"]) ? () => router.push(`/(ops)/advertiser-orgs/${w.orgId}` as never) : undefined}
        />
      )}
      skeleton={<SkeletonListRows lead="company" />}
      empty={{ icon: "credit-card", title: all?.length ? "None like that" : "No wallets yet", detail: all?.length ? undefined : "One appears once an advertiser tops up." }}
    />
  )
}
