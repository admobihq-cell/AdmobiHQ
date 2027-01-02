import { useQuery } from "@tanstack/react-query"

import { useCan, useOpsAuthReady, useOpsClient } from "@/lib/ops-client"

export const pausesKey = ["ops-pauses"] as const

/** The pause switches, for whoever holds `flags`: the API refuses everyone else. */
export function usePauses() {
  const client = useOpsClient()
  const can = useCan()
  return useQuery({
    queryKey: pausesKey,
    queryFn: () => client.pauses.list(),
    enabled: useOpsAuthReady() && can(["flags"]),
    staleTime: 30_000,
    // Live updates bring a change at once; this is for when they aren't connected.
    refetchInterval: 5 * 60_000,
    select: (data) => data.items,
  })
}
