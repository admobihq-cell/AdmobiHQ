import { useQuery } from "@tanstack/react-query"
import { Button, type Tone } from "@workspace/mobile-ui"
import {
  formatDate,
  formatKes,
  isUnpaidBillingDocument,
  matchesBillingFilter,
  type BillingDocumentFilter,
  type BillingDocumentListItemDto,
} from "@workspace/ops-contracts"
import { billingPillProps } from "@workspace/ops-contracts/billing-format"
import { useRouter } from "expo-router"
import { useState } from "react"

import { FilterMenus } from "@/components/app/filter-menus"
import { ListRow } from "@/components/app/list-row"
import { RecordList } from "@/components/app/record-list"
import { SkeletonListRows } from "@/components/app/skeleton"
import type { StatusChipVariant } from "@/components/app/status-chip"
import { SearchBox } from "@/components/ui/search-box"
import { SkeletonStatGrid, StatCard, StatGrid } from "@/components/ui/stat-card"
import { useOpsClient } from "@/lib/ops-client"

const FILTERS: { key: BillingDocumentFilter; label: string }[] = [
  { key: "unpaid", label: "Unpaid" },
  { key: "invoices", label: "Invoices" },
  { key: "quotes", label: "Quotes" },
  { key: "drafts", label: "Drafts" },
]

type PillTone = ReturnType<typeof billingPillProps>["tone"]
const VARIANT: Partial<Record<PillTone, StatusChipVariant>> = { good: "success", warning: "progress", serious: "attention" }
const TONES: Partial<Record<PillTone, Tone>> = { good: "good", warning: "review", serious: "bad" }
export const billingTone = (tone: PillTone): Tone => TONES[tone] ?? "neutral"

export const billingKeys = { all: ["billing-documents"] as const, one: (id: number) => ["billing-documents", id] as const, options: ["billing-documents", "options"] as const }

const owed = (docs: BillingDocumentListItemDto[]) => formatKes(docs.reduce((sum, doc) => sum + Math.max(doc.totalKes - doc.paidKes, 0), 0))

/** Quotes and invoices written by hand, for work billed outside the Paystack wallet. */
export function DocumentsTab() {
  const client = useOpsClient()
  const router = useRouter()
  const [filter, setFilter] = useState<BillingDocumentFilter | null>(null)
  const [search, setSearch] = useState("")
  const query = useQuery({ queryKey: billingKeys.all, queryFn: () => client.billingDocuments.list() })

  const docs = query.data?.items
  const words = search.trim().toLowerCase()
  const items = (docs ?? []).filter(
    (doc) => matchesBillingFilter(doc, filter ?? "all") && [doc.number, doc.customerName, doc.campaignName].some((text) => text?.toLowerCase().includes(words)),
  )
  const unpaid = docs?.filter(isUnpaidBillingDocument) ?? []
  const overdue = unpaid.filter((doc) => doc.paymentState === "overdue")

  return (
    <RecordList
      inset={14}
      source={{ items, loading: query.isPending, refreshing: query.isRefetching, error: query.error, refetch: () => void query.refetch() }}
      header={
        <>
          {docs ? (
            <StatGrid>
              <StatCard tone="money" label="Outstanding" value={owed(unpaid)} note={`${unpaid.length} open invoice${unpaid.length === 1 ? "" : "s"}`} />
              <StatCard tone={overdue.length ? "bad" : "card"} label="Overdue" value={owed(overdue)} note={`${overdue.length} past due`} />
            </StatGrid>
          ) : query.isPending ? (
            <SkeletonStatGrid count={2} />
          ) : null}
          <SearchBox value={search} onChange={setSearch} placeholder="Number or customer">
            <Button size="medium" icon="plus" label="New" onPress={() => router.push("/(ops)/finances/documents/edit/new" as never)} />
          </SearchBox>
          <FilterMenus menus={[{ label: "Show", options: FILTERS.map(({ key, label }) => ({ value: key, label })), value: filter, onChange: (key) => setFilter(key as BillingDocumentFilter | null) }]} />
        </>
      }
      renderRow={(doc) => {
        const pill = billingPillProps(doc)
        return (
          <ListRow
            title={doc.customerName}
            subtitle={`${doc.number} · ${doc.kind === "quote" ? "Quote" : "Invoice"}`}
            meta={`${doc.kind === "quote" ? "Valid until" : "Due"} ${formatDate(doc.dueDate)}`}
            amount={formatKes(doc.totalKes)}
            statusLabel={pill.label}
            statusVariant={VARIANT[pill.tone] ?? "muted"}
            showChevron={false}
            onPress={() => router.push(`/(ops)/finances/documents/${doc.id}` as never)}
          />
        )
      }}
      skeleton={<SkeletonListRows lead="none" />}
      empty={{ icon: "file-text", title: docs?.length ? "Nothing matches" : "No quotes or invoices yet", detail: docs?.length ? undefined : "For work billed outside the wallet. Payments recorded on them never change an advertiser's balance." }}
    />
  )
}
