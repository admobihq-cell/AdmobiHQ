import { useQuery } from "@tanstack/react-query"
import type { PlatformFlagKey, PublicConfigDto } from "@workspace/ops-contracts"

import { API_URL } from "@/lib/campaigns-client"

/** A switch ops controls. Off until we hear otherwise; the API refuses too, so an old answer can't do harm. */
export function usePlatformFlag(key: PlatformFlagKey): boolean {
  return useFlagState(key).on
}

/** `pending` tells "not known yet" apart from "off", for a screen that says it's off. */
export function useFlagState(key: PlatformFlagKey): { on: boolean; pending: boolean } {
  const { data, isPending } = useQuery({
    queryKey: ["platform-flags"],
    queryFn: async (): Promise<PublicConfigDto["flags"]> => {
      const res = await fetch(`${API_URL}/v1/public/config`)
      if (!res.ok) throw new Error(`Request failed (${res.status})`)
      return ((await res.json()) as PublicConfigDto).flags
    },
    staleTime: 5 * 60_000,
  })
  return { on: data?.[key] ?? false, pending: isPending }
}
