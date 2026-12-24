import type { OpsTab } from "@workspace/ops-contracts"

import { useNeedsYou } from "@/lib/use-needs-you"

/** Counts on the tabs. */
export function useTabBadges(): Partial<Record<OpsTab, { count: number; urgent?: boolean }>> {
  const { count } = useNeedsYou()
  return {
    campaigns: { count: count("campaigns") },
    finances: count("failed") > 0 ? { count: count("failed"), urgent: true } : { count: count("payments") },
    respond: { count: count("sos") + count("cases"), urgent: true },
  }
}
