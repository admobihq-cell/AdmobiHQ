import { useEffect, useState } from "react"
import { ScrollView, View } from "react-native"
import {
  Button,
  Card,
  Chip,
  Divided,
  EDGE,
  EmptyState,
  Icon,
  InfoRow,
  LoadError,
  Row,
  Screen,
  Sheet,
  SkeletonInfoRows,
  SkeletonRows,
  Text,
  TextInput,
  radii,
  type,
  useUi,
} from "@workspace/mobile-ui"
import {
  exportFileName,
  formatKes,
  type DateRangeKey,
  type TransactionDto,
  type WalletTransactionKind,
} from "@workspace/ops-contracts"
import { transactionsPath } from "@workspace/ops-contracts/customer-paths"

import { TransactionRow, signedAmount } from "@/components/wallet/transaction-row"
import { TransactionSheet } from "@/components/wallet/transaction-sheet"
import { useTransactions } from "@/lib/use-analytics"
import { formatCampaignError, useDownloadFile } from "@/lib/use-campaigns"
import { useOrgPermissions } from "@/lib/use-org"

const KINDS: { value: WalletTransactionKind | "all"; label: string }[] = [
  { value: "all", label: "All" },
  { value: "top_up", label: "Top-ups" },
  { value: "spend", label: "Spend" },
  { value: "refund", label: "Refunds" },
  { value: "adjustment", label: "Adjustments" },
  { value: "cash_refund", label: "Refunds to payer" },
]
const RANGES: { value: DateRangeKey; label: string }[] = [
  { value: "7d", label: "Last 7 days" },
  { value: "30d", label: "Last 30 days" },
  { value: "90d", label: "Last 90 days" },
  { value: "all", label: "All time" },
]
const SORTS = [
  { value: "date_desc", label: "Newest first" },
  { value: "date_asc", label: "Oldest first" },
  { value: "amount_desc", label: "Largest amount" },
  { value: "amount_asc", label: "Smallest amount" },
]

export default function TransactionsScreen() {
  const ui = useUi()
  const { can, isLoading: orgLoading } = useOrgPermissions()
  const canRead = can("billing:read")
  const [kind, setKind] = useState<WalletTransactionKind | "all">("all")
  const [range, setRange] = useState<DateRangeKey>("all")
  const [sort, setSort] = useState("date_desc")
  const [search, setSearch] = useState("")
  const [q, setQ] = useState("")
  const [page, setPage] = useState(1)
  const [selected, setSelected] = useState<TransactionDto | null>(null)
  const [options, setOptions] = useState(false)
  const download = useDownloadFile()

  // Wait for a pause in typing before asking the server.
  useEffect(() => {
    const timer = setTimeout(() => {
      setQ(search.trim())
      setPage(1)
    }, 300)
    return () => clearTimeout(timer)
  }, [search])

  const params = { range: { range }, kind: kind === "all" ? undefined : kind, q: q || undefined, sort, page }
  const query = useTransactions(params, { enabled: canRead })
  const data = query.data
  const filtered = kind !== "all" || q !== "" || range !== "all"

  if (!orgLoading && !canRead) {
    return (
      <Screen>
        <Card>
          <EmptyState icon="lock" title="No billing access" detail="Ask your account owner for billing access." />
        </Card>
      </Screen>
    )
  }

  return (
    <>
      <Screen refreshing={query.isRefetching} onRefresh={() => void query.refetch()}>
        <View
          style={{
            flexDirection: "row",
            alignItems: "center",
            gap: 10,
            height: 52,
            paddingHorizontal: 14,
            borderRadius: radii.button,
            backgroundColor: ui.fill,
          }}
        >
          <Icon name="search" size={18} color={ui.muted} />
          <TextInput
            value={search}
            onChangeText={setSearch}
            placeholder="Description or reference"
            placeholderTextColor={ui.muted}
            accessibilityLabel="Search transactions"
            autoCorrect={false}
            returnKeyType="search"
            style={{ flex: 1, fontSize: 16, color: ui.text }}
          />
        </View>
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          style={{ marginHorizontal: -EDGE, flexGrow: 0 }}
          contentContainerStyle={{ paddingHorizontal: EDGE, gap: 8 }}
        >
          {KINDS.map((k) => (
            <Chip
              key={k.value}
              label={k.label}
              selected={kind === k.value}
              onPress={() => {
                setKind(k.value)
                setPage(1)
              }}
            />
          ))}
        </ScrollView>
        <Button
          kind="secondary"
          size="medium"
          icon="sliders"
          label={`${RANGES.find((r) => r.value === range)!.label} · ${SORTS.find((s) => s.value === sort)!.label}`}
          onPress={() => setOptions(true)}
        />

        {query.error ? <LoadError message={formatCampaignError(query.error)} onRetry={() => void query.refetch()} /> : null}
        {download.error ? <LoadError message={formatCampaignError(download.error)} /> : null}

        {data && data.total > 0 ? (
          <Card flush>
            <Divided>
              <InfoRow label="Topped up" value={formatKes(data.summary.topUpsKes)} />
              <InfoRow label="Spent" value={formatKes(data.summary.spendKes)} />
              {data.summary.refundsKes ? <InfoRow label="Returned to your wallet" value={formatKes(data.summary.refundsKes)} /> : null}
              <InfoRow label="Change in balance" value={signedAmount(data.summary.netKes)} />
            </Divided>
          </Card>
        ) : null}

        {query.isPending ? (
          <>
            <Card flush>
              <SkeletonInfoRows />
            </Card>
            <Card flush>
              <SkeletonRows count={6} end="amount" />
            </Card>
          </>
        ) : data?.items.length ? (
          <Card flush>
            {data.items.map((t) => (
              <TransactionRow key={t.id} item={t} onPress={() => setSelected(t)} />
            ))}
          </Card>
        ) : data ? (
          <Card>
            <EmptyState
              icon="list"
              title={filtered ? "Nothing matches" : "No transactions yet"}
              detail={filtered ? "Try another word, kind or period." : "They appear here after your first top-up."}
            />
          </Card>
        ) : null}

        {data && data.totalPages > 1 ? (
          <View style={{ flexDirection: "row", alignItems: "center", gap: 10 }}>
            <Button
              kind="secondary"
              size="medium"
              label="Previous"
              disabled={page <= 1}
              onPress={() => setPage(page - 1)}
              style={{ flex: 1 }}
            />
            <Text style={{ ...type.meta, color: ui.muted }}>
              {data.page} of {data.totalPages}
            </Text>
            <Button
              kind="secondary"
              size="medium"
              label="Next"
              disabled={page >= data.totalPages}
              onPress={() => setPage(page + 1)}
              style={{ flex: 1 }}
            />
          </View>
        ) : null}
        {data && data.total > 0 ? (
          <Button
            kind="secondary"
            size="medium"
            icon="download"
            label="Export as CSV"
            loading={download.isPending}
            onPress={() =>
              download.mutate({
                path: transactionsPath({ ...params, page: undefined }, true),
                filename: exportFileName("transactions", null, "csv"),
              })
            }
          />
        ) : null}
      </Screen>

      <Sheet visible={options} onClose={() => setOptions(false)} title="Period and order" footer={<Button label="Done" onPress={() => setOptions(false)} />}>
        {[
          { title: "Period", items: RANGES, value: range as string, set: (v: string) => setRange(v as DateRangeKey) },
          { title: "Order", items: SORTS, value: sort, set: setSort },
        ].map((group) => (
          <View key={group.title} style={{ gap: 8 }}>
            <Text style={{ ...type.label, color: ui.muted }}>{group.title}</Text>
            <Card flush>
              <Divided>
                {group.items.map((item) => (
                  <Row
                    key={item.value}
                    title={item.label}
                    accessibilityLabel={item.value === group.value ? `${item.label}, selected` : item.label}
                    trailing={item.value === group.value ? <Icon name="check" /> : <View />}
                    onPress={() => {
                      group.set(item.value)
                      setPage(1)
                    }}
                  />
                ))}
              </Divided>
            </Card>
          </View>
        ))}
      </Sheet>
      <TransactionSheet item={selected} onClose={() => setSelected(null)} />
    </>
  )
}
