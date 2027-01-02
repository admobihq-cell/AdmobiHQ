import { useQuery, useQueryClient } from "@tanstack/react-query"
import type { CustomerViewPage, ListFilters, SavedViewDto, SavedViewUpdateInput } from "@workspace/ops-contracts"

import { useTokenGetter } from "@/lib/auth/use-token-getter"
import { authedFetch, jsonInit } from "@/lib/campaigns-client"

const TIMEOUT_MS = 20_000

/** Expo twin of customer-web's lib/use-saved-views.ts. Views belong to the person, so the two share one list. */
export function useSavedViews(page: CustomerViewPage, { enabled = true }: { enabled?: boolean } = {}) {
  const getToken = useTokenGetter()
  const queryClient = useQueryClient()
  const queryKey = ["customer-saved-views", page]
  const query = useQuery({
    queryKey,
    queryFn: async (): Promise<SavedViewDto[]> =>
      (await (await authedFetch(getToken, `/v1/customer/saved-views?page=${page}`)).json()).items,
    enabled,
    staleTime: 60_000,
  })

  const send = async (path: string, init: RequestInit) => {
    // Android never gives up on a dead connection, and React Native has no AbortSignal.timeout().
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), TIMEOUT_MS)
    try {
      await authedFetch(getToken, `/v1/customer/saved-views${path}`, { ...init, signal: controller.signal })
    } catch (error) {
      // After a lost answer too: it may have been saved.
      void queryClient.invalidateQueries({ queryKey })
      if ((error as { status?: number }).status === undefined)
        throw new Error("We lost the connection, so check your views before trying again.", { cause: error })
      throw error
    } finally {
      clearTimeout(timer)
    }
    await queryClient.invalidateQueries({ queryKey })
  }

  return {
    views: query.data ?? [],
    loading: query.isPending,
    failed: query.isError && !query.data,
    retry: () => void query.refetch(),
    save: (view: { name: string; isDefault: boolean; query: ListFilters }) => send("", jsonInit("POST", { page, ...view })),
    change: (view: SavedViewDto, input: SavedViewUpdateInput) => send(`/${view.id}`, jsonInit("PATCH", input)),
    remove: (view: SavedViewDto) => send(`/${view.id}`, { method: "DELETE" }),
  }
}
