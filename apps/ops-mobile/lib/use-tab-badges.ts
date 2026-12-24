import { useQuery } from "@tanstack/react-query"
import type { OpsTab } from "@workspace/ops-contracts"

import { useCan, useOpsAuthReady, useOpsClient } from "@/lib/ops-client"
import { useUnseenPayments } from "@/lib/use-finance"

type Badge = { count: number; urgent?: boolean }

/**
 * Counts on the tabs. Keys start with each list's own key, so acting on a campaign, case or incident
 * refreshes its badge too.
 */
export function useTabBadges(): Partial<Record<OpsTab, Badge>> {
  const client = useOpsClient()
  const ready = useOpsAuthReady()
  const can = useCan()
  const review = useQuery({
    queryKey: ["campaigns", "waiting"],
    queryFn: async () => (await client.campaigns.list({ status: "submitted", pageSize: 1 })).total,
    enabled: ready && can(["campaigns"]),
    staleTime: 60_000,
  })
  const incidents = useQuery({
    queryKey: ["safety", "waiting"],
    queryFn: async () => (await client.safety.list({ status: "new", pageSize: 1 })).total,
    enabled: ready && can(["safety"]),
    refetchInterval: 60_000,
  })
  const cases = useQuery({
    queryKey: ["support", "waiting"],
    queryFn: async () => (await client.support.list({ status: "open", pageSize: 1 })).total,
    enabled: ready && can(["support"]),
    staleTime: 60_000,
  })
  const payments = useUnseenPayments().data ?? 0
  return {
    campaigns: { count: review.data ?? 0 },
    finances: { count: payments },
    respond: { count: (incidents.data ?? 0) + (cases.data ?? 0), urgent: true },
  }
}
