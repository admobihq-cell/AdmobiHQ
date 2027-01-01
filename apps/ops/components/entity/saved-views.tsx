"use client"

import { useEffect, useState } from "react"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { Bookmark, Check, ChevronDown, Pencil, Star, Trash2 } from "lucide-react"
import { toast } from "sonner"

import { formatApiError } from "@workspace/ops-api-client"
import { mayHaveDefaultView, readListFilters, type ListFilters, type SavedViewDto, type SavedViewUpdateInput } from "@workspace/ops-contracts"
import { Button } from "@workspace/ui/components/button"
import { Checkbox } from "@workspace/ui/components/checkbox"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@workspace/ui/components/dialog"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@workspace/ui/components/dropdown-menu"
import { Input } from "@workspace/ui/components/input"
import { Label } from "@workspace/ui/components/label"

import { useOpsClient } from "@/lib/ops-client"
import type { ListParams } from "@/lib/use-list-params"

const NAME_MAX = 60
const SHARED_DEFAULT = "Drivers and customers share one default, so setting one here clears it for the other."
const same = (a: ListFilters, b: ListFilters) =>
  Object.keys(a).length === Object.keys(b).length && Object.entries(a).every(([name, value]) => b[name] === value)

/** Your own saved filters for this list: open, save, rename, delete, or pick the one the list opens with. */
export function SavedViews({ list, canSave = true }: { list: ListParams; canSave?: boolean }) {
  const client = useOpsClient()
  const queryClient = useQueryClient()
  const [dialog, setDialog] = useState<"save" | "manage" | null>(null)
  const queryKey = ["saved-views", list.key]
  const query = useQuery({ queryKey, queryFn: () => client.savedViews.list(list.key), staleTime: 60_000 })
  // Two pages can share a list key (customers and drivers): each shows its own views.
  const views = (query.data?.items ?? []).filter((view) => Object.entries(list.fixed).every(([name, value]) => view.query[name] === value))

  const mayHaveDefault = mayHaveDefaultView(list.key)
  const usual = mayHaveDefault ? views.find((view) => view.isDefault) : undefined
  const { bare, openFilters } = list
  useEffect(() => {
    if (bare && usual) openFilters(usual.query, "replace")
    // eslint-disable-next-line react-hooks/exhaustive-deps -- openFilters is new each render and reads the address when it runs
  }, [bare, usual])

  const refresh = () => queryClient.invalidateQueries({ queryKey })
  const save = useMutation({
    mutationFn: (view: { name: string; isDefault: boolean }) =>
      client.savedViews.create({ page: list.key, query: list.filters, ...view }),
    onSuccess: (view) => {
      toast.success(`Saved "${view.name}"`)
      setDialog(null)
      void refresh()
    },
  })

  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button variant="outline" size="sm">
            <Bookmark data-icon="inline-start" />
            Views
            <ChevronDown data-icon="inline-end" />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-64 max-w-[calc(100vw-2rem)]">
          {query.isPending ? (
            <p className="px-2 py-1.5 text-sm text-muted-foreground">Loading…</p>
          ) : query.isError ? (
            <DropdownMenuItem
              onSelect={(e) => {
                e.preventDefault()
                void query.refetch()
              }}
            >
              Couldn&apos;t load your views. Try again
            </DropdownMenuItem>
          ) : views.length === 0 ? (
            <p className="px-2 py-1.5 text-sm text-muted-foreground">No saved views yet. Choose filters, then save them here.</p>
          ) : (
            views.map((view) => {
              const open = same(readListFilters(list.key, view.query).filters, list.filters)
              return (
                <DropdownMenuItem key={view.id} onSelect={() => openFilters(view.query)}>
                  <Check aria-hidden className={open ? undefined : "invisible"} />
                  <span className="min-w-0 flex-1 truncate" title={view.name}>
                    {view.name}
                  </span>
                  {open ? <span className="sr-only">, open now</span> : null}
                  {view === usual ? <span className="text-xs text-muted-foreground">Default</span> : null}
                </DropdownMenuItem>
              )
            })
          )}
          <DropdownMenuSeparator />
          <DropdownMenuItem disabled={!canSave || !list.filtered} onSelect={() => setDialog("save")}>
            {list.filtered && canSave ? "Save these filters…" : "Choose a filter to save a view"}
          </DropdownMenuItem>
          {views.length > 0 ? <DropdownMenuItem onSelect={() => setDialog("manage")}>{mayHaveDefault ? "Rename, delete or set default…" : "Rename or delete…"}</DropdownMenuItem> : null}
        </DropdownMenuContent>
      </DropdownMenu>

      <Dialog
        open={dialog === "save"}
        onOpenChange={(open) => {
          if (open || save.isPending) return
          setDialog(null)
          save.reset()
        }}
      >
        <DialogContent>
          <form
            className="grid gap-4"
            onSubmit={(e) => {
              e.preventDefault()
              const form = new FormData(e.currentTarget)
              save.mutate({ name: String(form.get("name")).trim(), isDefault: form.get("default") === "on" })
            }}
          >
            <DialogHeader>
              <DialogTitle>Save these filters</DialogTitle>
              <DialogDescription>Only you can see your views. Opening one shows today&apos;s results.</DialogDescription>
            </DialogHeader>
            <div className="grid gap-2">
              <Label htmlFor="view-name">Name</Label>
              <Input
                id="view-name"
                name="name"
                required
                pattern=".*\S.*"
                maxLength={NAME_MAX}
                autoComplete="off"
                placeholder="Westlands to review"
                aria-invalid={save.isError}
                aria-describedby={save.isError ? "view-error" : undefined}
              />
            </div>
            {mayHaveDefault ? (
              <Label className="font-normal">
                <Checkbox name="default" />
                Open this list with these filters
              </Label>
            ) : null}
            {mayHaveDefault && list.key === "users" ? <p className="text-sm text-muted-foreground">{SHARED_DEFAULT}</p> : null}
            {save.isError ? (
              <p id="view-error" role="alert" className="text-sm text-destructive">
                {formatApiError(save.error)}
              </p>
            ) : null}
            <DialogFooter>
              <Button type="button" variant="outline" disabled={save.isPending} onClick={() => setDialog(null)}>
                Cancel
              </Button>
              <Button type="submit" loading={save.isPending} loadingText="Saving">
                Save view
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <Dialog open={dialog === "manage"} onOpenChange={(open) => !open && setDialog(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Your views</DialogTitle>
            <DialogDescription>
              {mayHaveDefault ? "The default opens by itself when you come to this list." : "This list always opens with every report."}
              {list.key === "users" ? ` ${SHARED_DEFAULT}` : ""}
            </DialogDescription>
          </DialogHeader>
          <ul className="max-h-[60dvh] divide-y overflow-y-auto">
            {views.map((view) => (
              // Your default must not replace the list you are looking at now, so the address is marked first.
              <ViewRow key={view.id} view={view} mayHaveDefault={mayHaveDefault} onChanging={() => bare && list.stay()} onChanged={refresh} />
            ))}
            {views.length === 0 ? <li className="py-3 text-sm text-muted-foreground">No saved views left.</li> : null}
          </ul>
        </DialogContent>
      </Dialog>
    </>
  )
}

function ViewRow({
  view,
  mayHaveDefault,
  onChanging,
  onChanged,
}: {
  view: SavedViewDto
  mayHaveDefault: boolean
  onChanging: () => void
  onChanged: () => Promise<void>
}) {
  const client = useOpsClient()
  const [mode, setMode] = useState<"rename" | "delete" | null>(null)
  const change = useMutation({
    mutationFn: async (input: SavedViewUpdateInput | "delete") => {
      onChanging()
      await (input === "delete" ? client.savedViews.delete(view.id) : client.savedViews.update(view.id, input))
      await onChanged()
    },
    onSuccess: () => setMode(null),
    onError: (error) => toast.error(formatApiError(error)),
  })
  const busy = change.isPending

  if (mode === "rename") {
    return (
      <li className="py-2">
        <form
          className="flex flex-wrap items-center gap-2"
          onSubmit={(e) => {
            e.preventDefault()
            change.mutate({ name: String(new FormData(e.currentTarget).get("name")).trim() })
          }}
        >
          <Input
            name="name"
            defaultValue={view.name}
            aria-label={`New name for ${view.name}`}
            required
            pattern=".*\S.*"
            maxLength={NAME_MAX}
            autoComplete="off"
            autoFocus
            className="min-w-40 flex-1"
          />
          <Button type="submit" size="sm" disabled={busy}>
            Save
          </Button>
          <Button type="button" size="sm" variant="outline" disabled={busy} onClick={() => setMode(null)}>
            Cancel
          </Button>
        </form>
      </li>
    )
  }
  return (
    <li className="flex flex-wrap items-center gap-2 py-2">
      <span className="min-w-32 flex-1 truncate text-sm" title={view.name}>
        {view.name}
      </span>
      {mode === "delete" ? (
        <>
          <Button size="sm" variant="destructive" autoFocus disabled={busy} onClick={() => change.mutate("delete")}>
            Delete this view
          </Button>
          <Button size="sm" variant="outline" disabled={busy} onClick={() => setMode(null)}>
            Keep
          </Button>
        </>
      ) : (
        <>
          {mayHaveDefault ? (
            <Button
              size="sm"
              variant="ghost"
              aria-pressed={view.isDefault}
              aria-label={`Default view: ${view.name}`}
              disabled={busy}
              onClick={() => change.mutate({ isDefault: !view.isDefault })}
            >
              <Star aria-hidden className={view.isDefault ? "fill-current" : undefined} />
              {view.isDefault ? "Default" : "Set default"}
            </Button>
          ) : null}
          <Button size="icon-sm" variant="ghost" aria-label={`Rename ${view.name}`} disabled={busy} onClick={() => setMode("rename")}>
            <Pencil aria-hidden />
          </Button>
          <Button size="icon-sm" variant="ghost" aria-label={`Delete ${view.name}`} disabled={busy} onClick={() => setMode("delete")}>
            <Trash2 aria-hidden />
          </Button>
        </>
      )}
    </li>
  )
}
