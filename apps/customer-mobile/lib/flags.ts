import { useQuery } from "@tanstack/react-query"
import type { PlatformFlagKey, PublicConfigDto } from "@workspace/ops-contracts"
import { fetchInTime } from "@workspace/ops-contracts/fetch-in-time"
import { noReasonGiven } from "@workspace/ops-contracts/service-status"

import { API_URL } from "@/lib/campaigns-client"

/** A switch ops controls. Off until we hear otherwise; the API refuses too, so an old answer can't do harm. */
export function usePlatformFlag(key: PlatformFlagKey): boolean {
  return useFlagState(key).on
}

/** `pending` tells "not known yet" apart from "off", for a screen that says it's off. */
export function useFlagState(key: PlatformFlagKey): { on: boolean; pending: boolean } {
  const { data, isPending } = useFlagsQuery()
  return { on: data?.[key] ?? false, pending: isPending }
}

/** Every switch at once. Undefined until we hear. */
export const usePlatformFlags = (): PublicConfigDto["flags"] | undefined => useFlagsQuery().data

function useFlagsQuery() {
  return useQuery({
    queryKey: ["platform-flags"],
    queryFn: async (): Promise<PublicConfigDto["flags"]> => {
      const res = await fetchInTime(`${API_URL}/v1/public/config`)
      if (!res.ok) throw new Error(noReasonGiven(res.status))
      return ((await res.json()) as PublicConfigDto).flags
    },
    staleTime: 5 * 60_000,
  })
}
