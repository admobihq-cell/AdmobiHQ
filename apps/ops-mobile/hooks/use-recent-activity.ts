import { useQueries } from "@tanstack/react-query"
import type { IconName } from "@workspace/mobile-ui"
import { LEDGER_KIND_LABEL, formatKes, type OpsPermission } from "@workspace/ops-contracts"

import { useCan, useOpsAuthReady, useOpsClient } from "@/lib/ops-client"
import { entityKeys } from "@/lib/query-keys"
import { caseFrom } from "@/lib/respond"
import { sentence } from "@/lib/sentence"
import { financeKeys } from "@/lib/use-finance"

export type RecentItem = { key: string; icon: IconName; title: string; detail: string; at: string; href: string }

const SHOWN = 6

/** The latest records this person may open: sign-ups for most, money for finance, cases for support. */
export function useRecentActivity() {
  const client = useOpsClient()
  const ready = useOpsAuthReady()
  const can = useCan()
  const on = (permission: OpsPermission) => ready && can([permission])
  const signUps = on("leads") || on("fleet") || on("drivers")
  const page = { page: 1, pageSize: 5 }

  const [leads, fleet, drivers, ledger, cases] = useQueries({
    queries: [
      { queryKey: entityKeys.recent("leads"), queryFn: () => client.leads.list(page), enabled: on("leads") },
      { queryKey: entityKeys.recent("fleet"), queryFn: () => client.fleet.list(page), enabled: on("fleet") },
      { queryKey: entityKeys.recent("drivers"), queryFn: () => client.drivers.list(page), enabled: on("drivers") },
      { queryKey: financeKeys.ledger("30d"), queryFn: () => client.finance.ledger("30d"), enabled: on("finances") && !signUps },
      { queryKey: ["support", "list", "recent"], queryFn: () => client.support.list(page), enabled: on("support") && !signUps && !on("finances") },
    ],
  })

  const items: RecentItem[] = [
    ...(leads.data?.items ?? []).map((l) => ({ key: `lead-${l.id}`, icon: "volume-2" as const, title: l.company_name, detail: `Campaign lead · ${l.contact_name}`, at: l.created_at, href: `/leads/${l.id}` })),
    ...(fleet.data?.items ?? []).map((f) => ({ key: `fleet-${f.id}`, icon: "truck" as const, title: f.company_name, detail: `Fleet partner · ${f.primary_contact_name}`, at: f.created_at, href: `/fleet/${f.id}` })),
    ...(drivers.data?.items ?? []).map((d) => ({ key: `driver-${d.id}`, icon: "user" as const, title: d.name, detail: `Driver · ${sentence(d.city)}`, at: d.created_at, href: `/drivers/${d.id}` })),
    ...(ledger.data?.rows ?? []).slice(0, SHOWN).map((r) => ({
      key: `ledger-${r.id}`,
      icon: r.amountKes < 0 ? ("arrow-up-right" as const) : ("arrow-down-left" as const),
      title: `${LEDGER_KIND_LABEL[r.kind]} · ${r.orgName}`,
      detail: formatKes(r.amountKes),
      at: r.occurredAt,
      href: "/finances?tab=ledger",
    })),
    ...(cases.data?.items ?? []).map((c) => ({ key: `case-${c.id}`, icon: "message-circle" as const, title: c.subject, detail: caseFrom(c), at: c.created_at, href: `/support/${c.id}` })),
  ]
  const queries = [leads, fleet, drivers, ledger, cases]
  return {
    items: items.sort((a, b) => b.at.localeCompare(a.at)).slice(0, SHOWN),
    loading: queries.some((q) => q.isLoading),
    refetch: () => queries.forEach((q) => q.isEnabled && void q.refetch()),
  }
}
