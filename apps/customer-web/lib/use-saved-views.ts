"use client"

import { useAuth } from "@clerk/nextjs"
import { useQuery, useQueryClient } from "@tanstack/react-query"
import type { CustomerViewPage, ListFilters, SavedViewDto, SavedViewUpdateInput } from "@workspace/ops-contracts"

import { authedFetch, jsonInit } from "@/lib/campaigns-client"

const TIMEOUT_MS = 20_000

/** Your own saved filters for a page. They belong to the person, so they stay when the organization changes. */
export function useSavedViews(page: CustomerViewPage, { enabled = true }: { enabled?: boolean } = {}) {
  const { getToken } = useAuth()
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
    try {
      await authedFetch(getToken, `/v1/customer/saved-views${path}`, { ...init, signal: AbortSignal.timeout(TIMEOUT_MS) })
    } catch (error) {
      // After a lost answer too: it may have been saved. Not waited for, or a dead connection would hold back the error.
      void queryClient.invalidateQueries({ queryKey })
      // No status: no answer came back, so the browser's own words ("Failed to fetch") would help nobody.
      if ((error as { status?: number }).status === undefined)
        throw new Error("We lost the connection, so check your views before trying again.", { cause: error })
      throw error
    }
    // Waited for, so the menu never closes on the old list.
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
