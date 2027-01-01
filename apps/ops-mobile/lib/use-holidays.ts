import type { OpsClient } from "@workspace/ops-api-client"
import { queryOptions } from "@tanstack/react-query"

export const HOLIDAYS_KEY = ["holidays"] as const

/** The greetings of the coming 12 months, read again while one is going out. */
export const holidaysQuery = (client: OpsClient) =>
  queryOptions({
    queryKey: HOLIDAYS_KEY,
    queryFn: () => client.holidays.list(),
    refetchInterval: (query) => (query.state.data?.items.some((h) => h.status === "sending") ? 5000 : false),
  })
