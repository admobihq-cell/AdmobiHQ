import { useInfiniteQuery, useMutation, useQueryClient } from "@tanstack/react-query"
import { RangeToolbar } from "@workspace/mobile-charts"
import { Button, Notice, Sheet, Text, Card, Divided, InfoRow, type as typeScale, useUi } from "@workspace/mobile-ui"
import {
  formatDateTime,
  formatKes,
  formatRelativeTime,
  type AdmobiMatch,
  type DateRangeKey,
  type PaystackResource,
  type PaystackRowDto,
} from "@workspace/ops-contracts"
import { useState } from "react"
import { Linking, View } from "react-native"

import { FilterChips } from "@/components/app/filter-chips"
import { ListRow } from "@/components/app/list-row"
import { RecordList, pagedSource } from "@/components/app/record-list"
import { SkeletonListRows } from "@/components/app/skeleton"
import type { StatusChipVariant } from "@/components/app/status-chip"
import { PickerField } from "@/components/finances/picker-field"
import { ApiErrorBanner } from "@/components/ui/api-error-banner"
import { SearchBox } from "@/components/ui/search-box"
import { StatCard, StatGrid } from "@/components/ui/stat-card"
import { formatOpsError } from "@/lib/format-error"
import { API_URL, useOpsClient } from "@/lib/ops-client"
import { sentence } from "@/lib/sentence"
import { financeKeys, rangeStart, usePaystackSummary } from "@/lib/use-finance"
import { useSearch } from "@/lib/use-search"

const VIEWS: { value: PaystackResource; label: string; empty: string }[] = [
  { value: "transactions", label: "Payments", empty: "No payments through Paystack in this period." },
  { value: "settlements", label: "Settlements", empty: "Paystack settles collected money to the bank on its own schedule." },
  { value: "transfers", label: "Transfers", empty: "Driver payouts you send appear here." },
  { value: "refunds", label: "Refunds", empty: "No refunds in this period." },
  { value: "disputes", label: "Disputes", empty: "A chargeback would appear here with its deadline." },
]

/** Paystack's own status values, per list. Refunds have no status filter there. */
const STATUSES: Partial<Record<PaystackResource, string[]>> = {
  transactions: ["success", "failed", "abandoned", "reversed"],
  settlements: ["success", "processing", "pending", "failed"],
  transfers: ["success", "pending", "failed", "reversed"],
  disputes: ["awaiting-merchant-feedback", "awaiting-bank-feedback", "pending", "resolved"],
}

const VARIANT: Record<string, StatusChipVariant> = {
  success: "success",
  processed: "success",
  resolved: "success",
  pending: "progress",
  processing: "progress",
  ongoing: "progress",
  queued: "progress",
  "awaiting-merchant-feedback": "attention",
  "needs-attention": "attention",
  failed: "attention",
}

const MATCH: Record<AdmobiMatch, string> = { credited: "In Admobi", not_credited: "Not credited in Admobi", not_ours: "Not an Admobi payment" }
const words = (value: string) => sentence(value.replace(/-/g, " "))
const channel = (value: string | null) => (value === "mobile_money" ? "M-Pesa" : value ? words(value) : null)

type Line = {
  id: number
  title: string
  subtitle: string
  /** Paystack and our records disagree. */
  problem: boolean
  amountKes: number
  status: string
  at: string | null
  facts: [string, string][]
  /** A payment Paystack took and we never credited: it can be checked again. */
  sync?: string
}

function lineOf<R extends PaystackResource>(resource: R, row: PaystackRowDto[R]): Line {
  const when = (iso: string | null) => (iso ? formatDateTime(iso) : "Not yet")
  if (resource === "transactions") {
    const t = row as PaystackRowDto["transactions"]
    return {
      id: t.id,
      title: t.orgName ?? t.email ?? t.reference,
      subtitle: t.status === "success" ? [MATCH[t.match], channel(t.channel)].filter(Boolean).join(" · ") : (t.gatewayResponse ?? channel(t.channel) ?? t.reference),
      problem: t.match === "not_credited",
      amountKes: t.amountKes,
      status: t.status,
      at: t.paidAt ?? t.createdAt,
      sync: t.match === "not_credited" ? t.reference : undefined,
      facts: [
        ["Reference", t.reference],
        ["Payer", t.email ?? "Not given"],
        ["Paid with", channel(t.channel) ?? "Not given"],
        ["Fees", t.feesKes === null ? "Not yet" : formatKes(t.feesKes)],
        ["Paid", when(t.paidAt)],
        ["Our records", MATCH[t.match]],
      ],
    }
  }
  if (resource === "settlements") {
    const s = row as PaystackRowDto["settlements"]
    return {
      id: s.id,
      title: "Settlement to the bank",
      subtitle: `${formatKes(s.totalKes)} collected, ${formatKes(s.feesKes)} fees`,
      problem: false,
      amountKes: s.netKes,
      status: s.status,
      at: s.settledAt ?? s.createdAt,
      facts: [
        ["Collected", formatKes(s.totalKes)],
        ["Fees", formatKes(s.feesKes)],
        ["Paid to the bank", formatKes(s.netKes)],
        ["Settled", when(s.settledAt)],
      ],
    }
  }
  if (resource === "transfers") {
    const t = row as PaystackRowDto["transfers"]
    return {
      id: t.id,
      title: t.recipientName ?? "Transfer",
      subtitle: t.payoutId ? (t.reason ?? "Driver payout") : "Sent outside Admobi",
      problem: !t.payoutId,
      amountKes: t.amountKes,
      status: t.status,
      at: t.createdAt,
      facts: [
        ["Reference", t.reference ?? "None"],
        ["Reason", t.reason ?? "Not given"],
        ["Our records", t.payoutId ? `Payout #${t.payoutId}` : "Sent outside Admobi"],
        ["Sent", when(t.createdAt)],
      ],
    }
  }
  if (resource === "refunds") {
    const r = row as PaystackRowDto["refunds"]
    const record = r.recorded ? "Taken off the wallet" : r.status === "failed" ? "No money moved" : r.orgId === null ? "Not an Admobi payment" : "Not taken off the wallet"
    return {
      id: r.id,
      title: r.orgName ?? "Refund",
      subtitle: record,
      problem: record === "Not taken off the wallet",
      amountKes: r.amountKes,
      status: r.status,
      at: r.createdAt,
      facts: [
        ["Payment", r.transactionReference ?? "Not given"],
        ["Refunded by", r.refundedBy ?? "Not given"],
        ["Note", r.note ?? "None"],
        ["Our records", record],
        ["Asked for", when(r.createdAt)],
      ],
    }
  }
  const d = row as PaystackRowDto["disputes"]
  return {
    id: d.id,
    title: d.category ? words(d.category) : "Dispute",
    subtitle: d.resolution ? words(d.resolution) : d.dueAt ? `Answer by ${formatDateTime(d.dueAt)}` : (d.transactionReference ?? "Open"),
    problem: !d.resolution && Boolean(d.dueAt),
    amountKes: d.amountKes,
    status: d.status,
    at: d.createdAt,
    facts: [
      ["Payment", d.transactionReference ?? "Not given"],
      ["Answer by", when(d.dueAt)],
      ["Resolution", d.resolution ? words(d.resolution) : "None yet"],
      ["Opened", when(d.createdAt)],
    ],
  }
}

/**
 * Paystack's own records, live, each matched to ours, so a payment it took that we never credited
 * stands out. Disputes are answered on Paystack.
 */
export function PaystackTab({ range, onRange }: { range: DateRangeKey; onRange: (range: DateRangeKey) => void }) {
  const ui = useUi()
  const client = useOpsClient()
  const queryClient = useQueryClient()
  const { text, setText, query } = useSearch()
  const [view, setView] = useState<PaystackResource>("transactions")
  const [status, setStatus] = useState<string | null>(null)
  const [open, setOpen] = useState<Line | null>(null)
  const summary = usePaystackSummary(range)
  // Paystack finds only an exact reference or email, wherever it falls in time.
  const term = view === "transactions" && query.length >= 4 ? query : ""

  const list = useInfiniteQuery({
    queryKey: ["ops-finance", "paystack", "list", view, status, range, term],
    initialPageParam: 1,
    queryFn: async ({ pageParam }) => {
      const page = await client.finance.paystack.list(view, {
        page: pageParam,
        perPage: 25,
        from: term ? undefined : rangeStart(range),
        status: status ?? undefined,
        ...(term.includes("@") ? { email: term } : term ? { reference: term } : {}),
      })
      return { page: page.page, pageCount: page.pageCount, items: page.rows.map((row) => lineOf(view, row)) }
    },
    getNextPageParam: (last) => (last.page < last.pageCount ? last.page + 1 : undefined),
    retry: false,
  })

  const refresh = () => queryClient.invalidateQueries({ queryKey: financeKeys.all })
  const sync = useMutation({
    mutationFn: (body: { reference: string } | { refunds: true }) => client.finance.paystack.sync(body),
    onSuccess: refresh,
  })
  const download = useMutation({
    mutationFn: async () => {
      const { url } = await client.finance.paystack.exportCsv({ from: rangeStart(range), status: view === "transactions" ? (status ?? undefined) : undefined })
      await Linking.openURL(url)
    },
  })
  const synced = sync.data
    ? sync.data.result
      ? sync.data.result === "settled"
        ? "Credited to the advertiser"
        : sync.data.result === "already_settled"
          ? "Already credited"
          : `Paystack says: ${words(sync.data.result)}`
      : sync.data.imported
        ? `Brought in ${sync.data.imported} refund${sync.data.imported === 1 ? "" : "s"}`
        : "Refunds already match"
    : null
  const failed = sync.error ?? download.error
  const figure = (value: number | undefined) => (value === undefined ? (summary.isError ? "—" : "…") : formatKes(value))
  const about = VIEWS.find((item) => item.value === view)!

  return (
    <>
      <RecordList
        inset={14}
        source={pagedSource(list)}
        header={
          <>
            <RangeToolbar value={range} onChange={onRange} />
            <StatGrid>
              <StatCard label="Balance" value={figure(summary.data?.balanceKes)} note="For driver payouts" />
              <StatCard label="Waiting to settle" value={figure(summary.data?.waitingToSettleKes)} note="Collected, not settled" />
              <StatCard label="Collected" value={figure(summary.data?.volumeKes)} note={summary.data ? `${summary.data.transactionCount} payments` : "In the period"} />
            </StatGrid>
            <FilterChips
              showAll={false}
              embedded
              options={VIEWS.map((item) => ({ key: item.value, label: item.label }))}
              selected={view}
              onSelect={(next) => {
                if (!next) return
                setView(next as PaystackResource)
                setStatus(null)
                setText("")
              }}
            />
            {view === "transactions" ? <SearchBox value={text} onChange={setText} placeholder="Exact reference or payer's email" /> : null}
            {STATUSES[view] ? (
              <PickerField
                label="Status"
                placeholder="Any"
                value={status ?? "any"}
                options={[{ value: "any", label: "Any" }, ...STATUSES[view]!.map((value) => ({ value, label: words(value) }))]}
                onSelect={(next) => setStatus(next === "any" ? null : next)}
              />
            ) : null}
            <View style={{ flexDirection: "row", gap: 8 }}>
              {view === "refunds" ? (
                <Button sends size="medium" kind="secondary" icon="refresh-cw" label="Match refunds" loading={sync.isPending} onPress={() => sync.mutate({ refunds: true })} />
              ) : null}
              {view === "transactions" ? (
                <Button size="medium" kind="secondary" icon="download" label="Download payments" loading={download.isPending} onPress={() => download.mutate()} />
              ) : null}
            </View>
            {synced && !open ? <Notice tone="good" icon="check" title={synced} onPress={() => sync.reset()} /> : null}
            {failed && !open ? (
              <ApiErrorBanner
                message={formatOpsError(failed, API_URL)}
                onDismiss={() => {
                  sync.reset()
                  download.reset()
                }}
              />
            ) : null}
          </>
        }
        renderRow={(line) => (
          <ListRow
            title={line.title}
            subtitle={line.subtitle}
            subtitleLines={2}
            subtitleBad={line.problem}
            amount={line.amountKes.toLocaleString("en-KE")}
            statusLabel={words(line.status)}
            statusVariant={VARIANT[line.status] ?? "muted"}
            time={line.at ? formatRelativeTime(line.at) : undefined}
            showChevron={false}
            onPress={() => {
              sync.reset()
              setOpen(line)
            }}
          />
        )}
        skeleton={<SkeletonListRows lead="none" lines={2} />}
        empty={{ icon: "credit-card", title: term ? "Nothing with that reference or email" : "Nothing here", detail: term ? "Paystack only finds an exact match." : about.empty }}
      />
      <Sheet
        visible={open !== null}
        onClose={() => setOpen(null)}
        title={open?.title ?? ""}
        footer={
          open?.sync && !synced ? (
            <Button sends label="Check this payment again" loading={sync.isPending} onPress={() => sync.mutate({ reference: open.sync! })} />
          ) : (
            <Button kind="secondary" label="Close" onPress={() => setOpen(null)} />
          )
        }
      >
        {open ? (
          <>
            {sync.error ? <Notice title={formatOpsError(sync.error, API_URL)} /> : synced ? <Notice tone="good" icon="check" title={synced} /> : null}
            {open.sync && !synced ? (
              <Text style={{ ...typeScale.body, color: ui.muted }}>Paystack took this payment but it isn&rsquo;t in the advertiser&rsquo;s wallet. Checking again credits it if Paystack confirms it.</Text>
            ) : null}
            <Card flush>
              <Divided>
                <InfoRow label="Amount" value={formatKes(open.amountKes)} tone="money" />
                <InfoRow label="Status" value={words(open.status)} />
                {open.facts.map(([label, value]) => (
                  <InfoRow key={label} label={label} value={value} />
                ))}
              </Divided>
            </Card>
          </>
        ) : null}
      </Sheet>
    </>
  )
}
