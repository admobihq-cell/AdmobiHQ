import { useQuery } from "@tanstack/react-query"

import { useOpsAuthReady, useOpsClient } from "@/lib/ops-client"

export const actionQueueKey = ["ops-action-queue"] as const

/** The attention queue the ops web bell shows. Six dashboard queries on the server, so only the Needs you screen asks for it. */
export function useActionQueue(wanted = true) {
  const client = useOpsClient()
  return useQuery({
    queryKey: actionQueueKey,
    queryFn: () => client.actionQueue.list("30d"),
    enabled: useOpsAuthReady() && wanted,
    staleTime: 60_000,
    select: (data) => data.items,
  })
}
