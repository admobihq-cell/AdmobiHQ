"use client"

import { useEffect } from "react"
import { useQuery, useQueryClient } from "@tanstack/react-query"

import { formatApiError } from "@workspace/ops-api-client"
import { mayHaveDefaultView, readListFilters, sameFilters, viewsFor } from "@workspace/ops-contracts"
import { SavedViewsMenu } from "@workspace/ui/components/saved-views"

import { useOpsClient } from "@/lib/ops-client"
import type { ListParams } from "@/lib/use-list-params"

/** Your own saved filters for this list: open, save, rename, delete, or pick the one the list opens with. */
export function SavedViews({ list, canSave = true }: { list: ListParams; canSave?: boolean }) {
  const client = useOpsClient()
  const queryClient = useQueryClient()
  const queryKey = ["saved-views", list.key]
  const query = useQuery({ queryKey, queryFn: () => client.savedViews.list(list.key), staleTime: 60_000 })
  const views = viewsFor(query.data?.items ?? [], list.fixed)

  const mayHaveDefault = mayHaveDefaultView(list.key)
  const usual = mayHaveDefault ? views.find((view) => view.isDefault) : undefined
  const { bare, openFilters } = list
  useEffect(() => {
    if (bare && usual) openFilters(usual.query, "replace")
    // eslint-disable-next-line react-hooks/exhaustive-deps -- openFilters is new each render and reads the address when it runs
  }, [bare, usual])

  const refresh = () => queryClient.invalidateQueries({ queryKey })
  /** The menu shows an error's own words, so a missing field or a lost connection is put plainly first. */
  const send = async (work: () => Promise<unknown>) => {
    try {
      await work()
    } catch (error) {
      throw new Error(formatApiError(error), { cause: error })
    }
  }
  const change = async (work: () => Promise<unknown>) => {
    // Your default must not replace the list you are looking at now, so the address is marked first.
    if (bare) list.stay()
    await send(work)
    await refresh()
  }

  return (
    <SavedViewsMenu
      views={views}
      loading={query.isPending}
      failed={query.isError}
      onRetry={() => void query.refetch()}
      isOpen={(view) => sameFilters(readListFilters(list.key, view.query).filters, list.filters)}
      onOpen={(view) => openFilters(view.query)}
      canSave={canSave && list.filtered}
      onSave={async (view) => {
        await send(() => client.savedViews.create({ page: list.key, query: list.filters, ...view }))
        void refresh()
      }}
      onChange={(view, input) => change(() => client.savedViews.update(view.id, input))}
      onDelete={(view) => change(() => client.savedViews.delete(view.id))}
      mayHaveDefault={mayHaveDefault}
      defaultNote={
        mayHaveDefault && list.key === "users"
          ? "Drivers and customers share one default, so setting one here clears it for the other."
          : undefined
      }
      placeholder="Westlands to review"
    />
  )
}
