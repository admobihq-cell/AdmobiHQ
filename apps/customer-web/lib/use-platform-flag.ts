"use client"

import { useQuery } from "@tanstack/react-query"
import type { PlatformFlagKey, PublicConfigDto } from "@workspace/ops-contracts"
import { publicApiFetch } from "@workspace/ops-api-client"

/** Whether ops has switched a feature on. Off until we know, because the API decides anyway. Pages can use `getPlatformFlags`. */
export function usePlatformFlag(key: PlatformFlagKey): boolean {
  const { data } = useQuery({
    queryKey: ["platform-flags"],
    queryFn: async () => {
      const res = await publicApiFetch<PublicConfigDto>("config")
      if (!res.ok) throw new Error(res.message)
      return res.data.flags
    },
    staleTime: 5 * 60_000,
  })
  return data?.[key] ?? false
}
