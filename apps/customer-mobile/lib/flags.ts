import { useQuery } from "@tanstack/react-query"
import type { PlatformFlagKey, PublicConfigDto } from "@workspace/ops-contracts"

import { API_URL } from "@/lib/campaigns-client"

/** A switch ops controls. Off until we hear otherwise; the API refuses too, so an old answer can't do harm. */
export function usePlatformFlag(key: PlatformFlagKey): boolean {
  const { data } = useQuery({
    queryKey: ["platform-flags"],
    queryFn: async (): Promise<PublicConfigDto["flags"]> => {
      const res = await fetch(`${API_URL}/v1/public/config`)
      if (!res.ok) throw new Error(`Request failed (${res.status})`)
      return ((await res.json()) as PublicConfigDto).flags
    },
    staleTime: 5 * 60_000,
  })
  return data?.[key] ?? false
}
