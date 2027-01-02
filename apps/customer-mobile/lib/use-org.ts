import { useQuery } from "@tanstack/react-query"

import { type AdvertiserOrgDto, type AdvertiserPermission, orgCan } from "@workspace/ops-contracts"

import { useTokenGetter } from "@/lib/auth/use-token-getter"
import { getOrg } from "@/lib/org-client"

export const ORG_QUERY_KEY = ["customer-org"] as const

/** Expo twin of customer-web's lib/use-org.ts — see that file for the rationale. */
export function useOrg({ enabled = true }: { enabled?: boolean } = {}) {
  const getToken = useTokenGetter()
  return useQuery<AdvertiserOrgDto>({
    queryKey: ORG_QUERY_KEY,
    queryFn: () => getOrg(getToken),
    staleTime: 60_000,
    enabled,
  })
}

export function useOrgPermissions(): {
  org: AdvertiserOrgDto | undefined
  /** What they may do isn't known, which is not the same as being allowed nothing. Also true when it failed to load. */
  isLoading: boolean
  failed: boolean
  retry: () => void
  can: (permission: AdvertiserPermission) => boolean
  isOwner: boolean
} {
  const { data, isLoading, isError, refetch } = useOrg()
  const failed = isError && !data
  return {
    org: data,
    isLoading: isLoading || failed,
    failed,
    retry: () => void refetch(),
    can: (permission) => orgCan(data, permission),
    isOwner: data?.isOwner ?? false,
  }
}
