"use client"

import Link from "next/link"
import { WALLET_FILTERS, WALLET_STATUS_VIEW, formatKes } from "@workspace/ops-contracts"

import { LedgerCard, type LedgerColumn } from "@workspace/ui/components/dashboard/ledger-card"
import { StatusPill } from "@workspace/ui/components/dashboard/status-pill"
import { Money } from "@workspace/ui/components/private-amounts"
import { useAddressValue } from "@/lib/use-list-params"
import type { WalletRowDto, WalletStatus } from "@workspace/ops-contracts"

const COLUMNS: LedgerColumn<WalletRowDto>[] = [
  {
    key: "org",
    header: "Account",
    className: "min-w-44",
    render: (w) => (
      <Link href={`/advertiser-orgs/${w.orgId}`} className="font-medium hover:underline">
        {w.orgName}
      </Link>
    ),
  },
  { key: "balance", header: "Balance", align: "right", render: (w) => formatKes(w.balanceKes) },
  { key: "committed", header: "Committed", align: "right", render: (w) => formatKes(w.committedKes) },
  {
    key: "available",
    header: "Available",
    align: "right",
    render: (w) => <span className={w.availableKes < 0 ? "font-medium text-destructive" : undefined}><Money>{formatKes(w.availableKes)}</Money></span>,
  },
  { key: "runway", header: "Runway", align: "right", render: (w) => (w.runwayDays === null ? "—" : `${w.runwayDays} day${w.runwayDays === 1 ? "" : "s"}`) },
  { key: "last", header: "Last top-up", render: (w) => w.lastTopUpOn ?? "None" },
  { key: "status", header: "Status", render: (w) => <StatusPill tone={WALLET_STATUS_VIEW[w.status].tone}>{WALLET_STATUS_VIEW[w.status].label}</StatusPill> },
]

/** One row per advertiser with a wallet, grouped by whether they can cover what they have booked. */
export function WalletsTab({ wallets }: { wallets: WalletRowDto[] }) {
  const [filter, setFilter] = useAddressValue<"all" | WalletStatus>("wallet_status", "all", WALLET_FILTERS.map((f) => f.value))
  const count = (s: WalletStatus) => wallets.filter((w) => w.status === s).length
  const rows = wallets
    .filter((w) => filter === "all" || w.status === filter)
    // Trouble first: the least available funds lead.
    .sort((a, b) => a.availableKes - b.availableKes)

  return (
    <LedgerCard
      title="Wallets"
      description="Funds held for each advertiser, and whether they cover live and scheduled budgets"
      summary={[
        { label: "Wallets", value: wallets.length, note: "Accounts with ledger activity" },
        { label: "Funds held", value: formatKes(wallets.reduce((sum, w) => sum + w.balanceKes, 0)), note: "Owed to advertisers" },
        { label: "Short of funds", value: count("short"), note: "Budgets exceed balance" },
        { label: "Inactive", value: count("inactive"), note: "No activity in 60 days" },
      ]}
      filterTabs={{
        tabs: WALLET_FILTERS.map((f) => ({ ...f, count: f.value === "all" ? wallets.length : count(f.value) })),
        value: filter,
        onChange: (v) => setFilter(v as typeof filter),
      }}
      columns={COLUMNS}
      rows={rows}
      rowKey={(w) => String(w.orgId)}
      empty={wallets.length === 0 ? "Wallets appear here once an advertiser has ledger activity." : "Nothing matches this filter."}
    />
  )
}
