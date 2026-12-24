import { useQuery } from "@tanstack/react-query"
import { shouldSearch, type SearchResponseDto } from "@workspace/ops-contracts"

import { useTokenGetter } from "@/lib/auth/use-token-getter"
import { authedFetch } from "@/lib/campaigns-client"

/** The same search the web's command palette uses: campaigns, billing, support and media. */
export function useSearch(q: string) {
  const getToken = useTokenGetter()
  return useQuery({
    queryKey: ["customer-search", q],
    queryFn: async (): Promise<SearchResponseDto> =>
      (await authedFetch(getToken, `/v1/customer/search?q=${encodeURIComponent(q)}`)).json(),
    enabled: shouldSearch(q),
    staleTime: 30_000,
  })
}
