import { useQuery } from "@tanstack/react-query"
import { shouldSearch, type SearchResponseDto } from "@workspace/ops-contracts"

import { useTokenGetter } from "@/lib/auth/use-token-getter"
import { authedFetch } from "@/lib/driver-profile"

/** The same search the web's command palette uses: payouts, support, SOS reports, documents and updates. */
export function useSearch(q: string) {
  const getToken = useTokenGetter()
  return useQuery({
    queryKey: ["driver-search", q],
    queryFn: async (): Promise<SearchResponseDto> =>
      (await authedFetch(getToken, `/v1/driver/search?q=${encodeURIComponent(q)}`)).json(),
    enabled: shouldSearch(q),
    staleTime: 30_000,
  })
}
