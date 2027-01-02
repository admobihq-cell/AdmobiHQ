import type { OpsTab } from "@workspace/ops-contracts"

import { useNeedsYou } from "@/lib/use-needs-you"

/** Counts on the tabs. */
export function useTabBadges(): Partial<Record<OpsTab, { count: number; urgent?: boolean }>> {
  const { count } = useNeedsYou()
  return {
    campaigns: { count: count("campaigns") },
    finances: count("failed") > 0 ? { count: count("failed"), urgent: true } : { count: count("payments") },
    // These tabs only show for someone with few other sections, and the bell leaves new enquiries out.
    "tab-drivers": { count: count("drivers") },
    "tab-fleet": { count: count("fleet") },
    "tab-leads": { count: count("leads") },
    respond: { count: count("sos") + count("cases"), urgent: true },
  }
}
