import { useScrollToTop } from "@react-navigation/native"
import { DeltaPill } from "@workspace/mobile-charts"
import { useEffect, useRef, useState } from "react"
import { useLocalSearchParams, useRouter, type Href } from "expo-router"
import { type ScrollView, View } from "react-native"
import {
  BigAmount,
  BlockableButton,
  Button,
  Card,
  CardHeader,
  Divided,
  EDGE,
  EmptyState,
  GAP,
  LoadError,
  MoneyBand,
  Notice,
  ProgressBar,
  Row,
  SavedNote,
  Screen,
  SelectChip,
  SkeletonAmount,
  SkeletonBars,
  SkeletonRows,
  TabHeader,
  Text,
  TourTarget,
  radii,
  type,
  useBlockedReason,
  useHideAmounts,
  useUi,
} from "@workspace/mobile-ui"
import { exportFileName, formatKes, type TransactionDto } from "@workspace/ops-contracts"
import { fundingCopy } from "@workspace/ops-contracts/billing-format"
import { shortDate } from "@workspace/ops-contracts/campaign-flight"
import { cleanKes, moneyBreakdown, monthLabel } from "@workspace/ops-contracts/wallet"

import { OrgNotice } from "@/components/account-gate"
import { LightStatusBar } from "@/components/app/light-status-bar"
import { useChartPalette } from "@/lib/chart-palette"
import { usePeriod } from "@/components/reports/use-period"
import { RefundSheet } from "@/components/wallet/refund-sheet"
import { TopUpSheet } from "@/components/wallet/top-up-sheet"
import { TransactionRow } from "@/components/wallet/transaction-row"
import { TransactionSheet } from "@/components/wallet/transaction-sheet"
import { plainKes } from "@/lib/campaign-view"
import { useFinanceSummary, useTransactions } from "@/lib/use-analytics"
import { formatCampaignError, useDownloadFile } from "@/lib/use-campaigns"
import { useOrgPermissions } from "@/lib/use-org"

const NO_LEDGER = "Your transactions appear here after your first top-up."

/** Named amounts with a bar each, largest first. */
function Bars({ rows, empty }: { rows: { name: string; value: number }[]; empty: string }) {
  const { hide, hideAll } = useHideAmounts()
  const ui = useUi()
  const top = Math.max(...rows.map((r) => r.value), 0)
  if (top <= 0) return <Text style={{ ...type.body, color: ui.muted }}>{empty}</Text>
  return rows.map((row) => (
    <View key={row.name} style={{ gap: 6 }} accessible accessibilityLabel={hide(`${row.name}, ${formatKes(row.value)}`)}>
      <View style={{ flexDirection: "row", justifyContent: "space-between", gap: 12 }}>
        <Text style={{ ...type.label, flexShrink: 1 }} numberOfLines={1}>
          {row.name}
        </Text>
        <Text style={{ ...type.amount, fontSize: 14 }}>{hideAll(plainKes(row.value))}</Text>
      </View>
      <ProgressBar fraction={row.value / top} tone="money" height={8} />
    </View>
  ))
}

export default function WalletScreen() {
  const { hideAll } = useHideAmounts()
  const ui = useUi()
  const router = useRouter()
  const scrollRef = useRef<ScrollView>(null)
  useScrollToTop(scrollRef)
  const params = useLocalSearchParams<{ tab?: string; topup?: string; document?: string }>()
  const { can, isLoading: orgLoading, failed: orgFailed, retry: retryOrg } = useOrgPermissions()
  const canRead = can("billing:read")
  const canWrite = can("billing:write")
  const blocked = useBlockedReason() !== null

  const period = usePeriod("30d")
  const palette = useChartPalette()
  const [topUp, setTopUp] = useState<string | null>(null)
  const [refunding, setRefunding] = useState(false)
  const [selected, setSelected] = useState<TransactionDto | null>(null)

  // The balance must not change with the chart's range, and Home asks for the same 30 days.
  const wallet = useFinanceSummary({ range: "30d" }, { enabled: canRead })
  const spending = useFinanceSummary(period.range, { enabled: canRead })
  const recent = useTransactions({ range: { range: "90d" }, sort: "date_desc" }, { enabled: canRead })
  const download = useDownloadFile()

  // Links from notifications and other screens: `?topup=5000` opens the sheet, `?tab=invoices`
  // opens that list, and `&document=5` one invoice in it. Each is used once, so coming back to the tab doesn't repeat it.
  const { tab, topup, document } = params
  useEffect(() => {
    if (topup !== undefined) {
      if (canWrite && !blocked) setTopUp(cleanKes(topup, false))
      if (!orgLoading) router.setParams({ topup: undefined })
    }
    if (tab !== undefined) {
      router.setParams({ tab: undefined, document: undefined })
      if (["transactions", "invoices", "statements"].includes(tab))
        router.push(`/wallet/${tab}${document ? `?document=${document}` : ""}` as Href)
    }
  }, [topup, tab, document, canWrite, blocked, orgLoading, router])

  if (!orgLoading && !canRead) {
    return (
      <Screen header={<TabHeader title="Wallet" />}>
        <Card>
          <EmptyState icon="lock" title="No billing access" detail="Ask your account owner for billing access." />
        </Card>
      </Screen>
    )
  }

  const f = wallet.data
  const s = spending.data
  const available = f ? (f.availableKes ?? 0) : null
  const funding = f ? fundingCopy(f) : null
  const level = f?.funding.level
  const spendEmpty = f?.hasLedgerRows ? "No spending in this period." : NO_LEDGER
  const charges = f?.upcomingCharges ?? []
  const nothing = !f && (orgFailed || wallet.isError)

  const refresh = () => {
    if (orgFailed) return retryOrg()
    void wallet.refetch()
    void spending.refetch()
    void recent.refetch()
  }

  return (
    <>
      <Screen scrollRef={scrollRef} flush topColor={ui.money} refreshing={wallet.isRefetching} onRefresh={refresh}>
        <LightStatusBar />
        <MoneyBand>
          <Text style={{ ...type.section, color: ui.onMoney }} accessibilityRole="header">
            Wallet
          </Text>
          <TourTarget id="wallet-balance" style={{ alignItems: "center", gap: 10 }}>
            <Text style={{ ...type.label, color: ui.onMoneyMuted }}>Available now</Text>
            {f || nothing ? <BigAmount value={available} onMoney /> : <SkeletonAmount onMoney />}
            {f ? (
              <View
                style={{
                  paddingHorizontal: 12,
                  paddingVertical: 6,
                  borderRadius: radii.pill,
                  backgroundColor: "rgba(28, 26, 23, 0.24)",
                }}
              >
                <Text style={{ ...type.label, color: ui.onMoney }}>{formatKes(f.committedKes)} held for campaigns</Text>
              </View>
            ) : null}
            <SavedNote queries={[wallet]} color={ui.onMoneyMuted} />
          </TourTarget>
          <View style={{ flexDirection: "row", gap: 10 }}>
            {canWrite ? (
              <TourTarget id="wallet-top-up" style={{ flex: 1 }}>
                <BlockableButton kind="onMoney" icon="arrow-up" label="Top up" onPress={() => setTopUp("")} />
              </TourTarget>
            ) : null}
            <Button
              kind="onMoneySoft"
              icon="file-text"
              label="Statements"
              onPress={() => router.push("/wallet/statements")}
              style={{ flex: 1 }}
            />
          </View>
        </MoneyBand>

        <View style={{ paddingHorizontal: EDGE, gap: GAP }}>
          <OrgNotice />
          {nothing ? (
            <LoadError
              message={wallet.error ? formatCampaignError(wallet.error) : "We couldn't load your wallet."}
              note="Your money is safe."
              onRetry={refresh}
            />
          ) : null}
          {download.error ? <LoadError message={formatCampaignError(download.error)} /> : null}

          {funding ? (
            level === "short" || level === "low" || (available ?? 0) < 0 ? (
              <Notice
                tone={level === "low" ? "review" : "bad"}
                icon="credit-card"
                title={funding.headline}
                detail={funding.detail}
                onPress={canWrite && !blocked ? () => setTopUp("") : undefined}
              />
            ) : (
              <Card>
                <Text style={type.card}>{funding.headline}</Text>
                <Text style={{ ...type.body, color: ui.muted }}>{funding.detail}</Text>
              </Card>
            )
          ) : null}

          {nothing && !s ? null : (
            <Card>
              <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 12 }}>
                <Text style={{ ...type.card, flexShrink: 1 }} accessibilityRole="header">
                  Spent by campaign
                </Text>
                <SelectChip title="Period" options={period.options} value={period.value} onChange={period.select} />
              </View>
              {spending.error && !s ? (
                <Text style={{ ...type.body, color: ui.muted }}>We couldn&apos;t load this. Pull down to try again.</Text>
              ) : !s ? (
                <SkeletonBars />
              ) : (
                <>
                  <View style={{ flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 8 }}>
                    <Text style={type.section}>{formatKes(s.spentKes.current)}</Text>
                    <DeltaPill delta={s.spentKes} good="neutral" palette={palette} />
                  </View>
                  <Bars rows={s.spendByCampaign} empty={spendEmpty} />
                  {s.spendByCategory.some((row) => row.value > 0) ? (
                    <>
                      <View style={{ height: 1, backgroundColor: ui.hairline }} />
                      <Text style={{ ...type.label, color: ui.muted }}>What it paid for</Text>
                      <Bars rows={s.spendByCategory} empty={spendEmpty} />
                    </>
                  ) : null}
                </>
              )}
            </Card>
          )}

          {nothing && !recent.data ? null : (
            <Card flush>
              <CardHeader title="Activity" action={{ label: "See all", onPress: () => router.push("/wallet/transactions") }} />
              {recent.isPending ? (
                <SkeletonRows count={5} end="amount" />
              ) : recent.error && !recent.data ? (
                <Text style={{ ...type.body, color: ui.muted, padding: 14 }}>
                  We couldn&apos;t load this. Pull down to try again.
                </Text>
              ) : recent.data?.items.length ? (
                recent.data.items.slice(0, 5).map((t) => <TransactionRow key={t.id} item={t} onPress={() => setSelected(t)} />)
              ) : (
                <Text style={{ ...type.body, color: ui.muted, padding: 14 }}>
                  {f?.hasLedgerRows ? "Nothing in the last 90 days." : NO_LEDGER}
                </Text>
              )}
            </Card>
          )}

          {f?.hasLedgerRows ? (
            <Card flush>
              <CardHeader title="Where your money is" />
              <Divided>
                {moneyBreakdown(f).map((row) => (
                  <View
                    key={row.label}
                    accessible
                    style={{ flexDirection: "row", alignItems: "center", gap: 16, paddingHorizontal: 14, paddingVertical: 11 }}
                  >
                    <View style={{ flex: 1 }}>
                      <Text style={row.total ? type.row : { ...type.body, fontSize: 15 }}>{row.label}</Text>
                      {row.total ? null : <Text style={{ ...type.meta, color: ui.muted }}>{row.note}</Text>}
                    </View>
                    <Text
                      style={{
                        ...type.amount,
                        fontWeight: row.total ? "800" : "600",
                        color: row.total && row.value < 0 ? ui.onBadSoft : ui.text,
                      }}
                    >
                      {row.value < 0 ? "−" : ""}
                      {hideAll(plainKes(Math.abs(row.value)))}
                    </Text>
                  </View>
                ))}
              </Divided>
            </Card>
          ) : null}

          {charges.length > 0 ? (
            <Card flush>
              <CardHeader title="Coming up" detail={formatKes(charges.reduce((sum, c) => sum + c.remainingKes, 0))} />
              <Text style={{ ...type.meta, color: ui.muted, paddingHorizontal: 14 }}>
                Planned spend on scheduled campaigns, not a bill
              </Text>
              {charges.map((c) => (
                <Row
                  key={c.campaignId}
                  icon="calendar"
                  title={c.campaignName}
                  detail={`Starts ${shortDate(c.startsOn)}`}
                  value={hideAll(plainKes(c.remainingKes))}
                  onPress={() => router.push(`/campaigns/${c.campaignId}`)}
                />
              ))}
            </Card>
          ) : null}

          {s && s.moneyInOut.length > 0 ? (
            <Card flush>
              <CardHeader title="Money in and out" />
              <Divided>
                {[...s.moneyInOut].reverse().map((m) => (
                  <View key={m.period} style={{ flexDirection: "row", gap: 12, paddingHorizontal: 14, paddingVertical: 12 }}>
                    <Text style={{ ...type.row, flex: 1 }}>{monthLabel(m.period)}</Text>
                    <Text style={{ ...type.amount, fontSize: 14, color: ui.onGoodSoft }}>+{hideAll(plainKes(m.inKes))}</Text>
                    <Text style={{ ...type.amount, fontSize: 14 }}>−{hideAll(plainKes(m.outKes))}</Text>
                  </View>
                ))}
              </Divided>
            </Card>
          ) : null}

          <TourTarget id="wallet-more">
            <Card flush>
              <Divided inset={66}>
                <Row
                  icon="file"
                  title="Invoices"
                  detail="Receipts, quotes and invoices"
                  onPress={() => router.push("/wallet/invoices")}
                />
                <Row
                  icon="download"
                  title="Budget statement"
                  detail={download.isPending ? "Preparing…" : "PDF of every campaign and its budget"}
                  onPress={
                    download.isPending
                      ? undefined
                      : () =>
                          download.mutate({
                            path: "/v1/customer/campaigns/statement",
                            filename: exportFileName("campaign budget statement", null, "pdf"),
                          })
                  }
                />
                {canWrite && (available ?? 0) > 0 ? (
                  <Row
                    icon="corner-up-left"
                    title="Request a refund"
                    detail="Send unused credit back to you"
                    onPress={() => setRefunding(true)}
                  />
                ) : null}
                <Row icon="help-circle" title="Billing help" onPress={() => router.push("/settings/support")} />
              </Divided>
            </Card>
          </TourTarget>
        </View>
      </Screen>

      {topUp !== null && !blocked ? (
        <TopUpSheet key={topUp} visible onClose={() => setTopUp(null)} summary={f} initialAmount={topUp} />
      ) : null}
      {refunding ? <RefundSheet visible onClose={() => setRefunding(false)} availableKes={Math.max(0, available ?? 0)} /> : null}
      {period.calendar}
      <TransactionSheet item={selected} onClose={() => setSelected(null)} />
    </>
  )
}
