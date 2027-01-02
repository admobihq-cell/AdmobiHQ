import { keepPreviousData, useQuery } from "@tanstack/react-query"
import type { DateRangeKey } from "@workspace/ops-contracts"

import { formatOpsError } from "@/lib/format-error"
import { API_URL, useOpsAuthReady, useOpsClient } from "@/lib/ops-client"
import { statsKeys } from "@/lib/query-keys"

export function useDashboardStats(range: DateRangeKey, wanted = true) {
  const authReady = useOpsAuthReady()
  const client = useOpsClient()
  const query = useQuery({
    queryKey: statsKeys.stats(range),
    queryFn: () => client.stats.get({ range }),
    enabled: authReady && wanted,
    placeholderData: keepPreviousData,
  })
  return {
    stats: query.data ?? null,
    query,
    loading: query.isLoading,
    refreshing: query.isRefetching,
    error: query.error ? formatOpsError(query.error, API_URL) : null,
    refetch: () => {
      if (wanted) void query.refetch()
    },
  }
}
