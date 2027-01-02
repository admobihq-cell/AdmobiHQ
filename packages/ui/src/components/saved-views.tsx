"use client"

import * as React from "react"
import { Bookmark, Check, ChevronDown, Pencil, Star, Trash2 } from "lucide-react"
import { toast } from "sonner"

import type { SavedViewDto, SavedViewUpdateInput } from "@workspace/ops-contracts"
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

const NAME_MAX = 60
const messageOf = (error: unknown) => (error instanceof Error && error.message ? error.message : "Something went wrong. Try again.")

/** One request at a time, with its error kept for the screen. */
function useRequest() {
  const [busy, setBusy] = React.useState(false)
  const [error, setError] = React.useState<string | null>(null)
  const running = React.useRef(false)
  const run = async (work: () => Promise<void>) => {
    if (running.current) return
    running.current = true
    setBusy(true)
    setError(null)
    try {
      await work()
    } catch (e) {
      setError(messageOf(e))
    } finally {
      running.current = false
      setBusy(false)
    }
  }
  return { busy, error, run, clear: () => setError(null) }
}

/**
 * Your own saved filters for one page: open, save, rename, delete, or pick the one the page opens with. The page
 * brings the views and the requests; ops lists and the advertiser's Reports page share this menu.
 */
export function SavedViewsMenu({
  views,
  loading,
  failed,
  onRetry,
  isOpen,
  onOpen,
  canSave,
  onSave,
  onChange,
  onDelete,
  mayHaveDefault = true,
  defaultNote,
  what = "list",
  placeholder,
}: {
  views: SavedViewDto[]
  loading: boolean
  failed: boolean
  onRetry: () => void
  /** The page shows exactly this view now. */
  isOpen: (view: SavedViewDto) => boolean
  onOpen: (view: SavedViewDto) => void
  /** False when there is nothing chosen to save. */
  canSave: boolean
  /** These three reject with the message to show. */
  onSave: (view: { name: string; isDefault: boolean }) => Promise<unknown>
  onChange: (view: SavedViewDto, input: SavedViewUpdateInput) => Promise<unknown>
  onDelete: (view: SavedViewDto) => Promise<unknown>
  mayHaveDefault?: boolean
  /** Something to know before choosing a default. */
  defaultNote?: string
  /** What the filters belong to: "Open this list with these filters". */
  what?: string
  placeholder: string
}) {
  const [dialog, setDialog] = React.useState<"save" | "manage" | null>(null)
  const save = useRequest()
  // The menu item that opened a dialog is gone by the time it closes, so the keyboard goes back to the button.
  const trigger = React.useRef<HTMLButtonElement>(null)
  const backToTrigger = (event: Event) => {
    event.preventDefault()
    trigger.current?.focus()
  }

  return (
    <>
      {/* Not modal: two copies of Radix's layer code are installed, and a dialog opened from a modal menu left the whole page unclickable. */}
      <DropdownMenu modal={false}>
        <DropdownMenuTrigger asChild>
          <Button ref={trigger} variant="outline" size="sm">
            <Bookmark data-icon="inline-start" />
            Views
            <ChevronDown data-icon="inline-end" />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-64 max-w-[calc(100vw-2rem)]">
          {loading ? (
            <p className="px-2 py-1.5 text-sm text-muted-foreground">Loading…</p>
          ) : failed ? (
            <DropdownMenuItem
              onSelect={(e) => {
                e.preventDefault()
                onRetry()
              }}
            >
              Couldn&apos;t load your views. Try again
            </DropdownMenuItem>
          ) : views.length === 0 ? (
            <p className="px-2 py-1.5 text-sm text-muted-foreground">No saved views yet. Choose filters, then save them here.</p>
          ) : (
            views.map((view) => {
              const open = isOpen(view)
              return (
                <DropdownMenuItem key={view.id} onSelect={() => onOpen(view)}>
                  <Check aria-hidden className={open ? undefined : "invisible"} />
                  <span className="min-w-0 flex-1 truncate" title={view.name}>
                    {view.name}
                  </span>
                  {open ? <span className="sr-only">, open now</span> : null}
                  {mayHaveDefault && view.isDefault ? <span className="text-xs text-muted-foreground">Default</span> : null}
                </DropdownMenuItem>
              )
            })
          )}
          <DropdownMenuSeparator />
          <DropdownMenuItem disabled={!canSave} onSelect={() => setDialog("save")}>
            {canSave ? "Save these filters…" : "Choose a filter to save a view"}
          </DropdownMenuItem>
          {views.length > 0 ? (
            <DropdownMenuItem onSelect={() => setDialog("manage")}>
              {mayHaveDefault ? "Rename, delete or set default…" : "Rename or delete…"}
            </DropdownMenuItem>
          ) : null}
        </DropdownMenuContent>
      </DropdownMenu>

      <Dialog
        open={dialog === "save"}
        onOpenChange={(open) => {
          if (open || save.busy) return
          setDialog(null)
          save.clear()
        }}
      >
        <DialogContent onCloseAutoFocus={backToTrigger}>
          <form
            className="grid gap-4"
            onSubmit={(e) => {
              e.preventDefault()
              const form = new FormData(e.currentTarget)
              const name = String(form.get("name")).trim()
              void save.run(async () => {
                await onSave({ name, isDefault: form.get("default") === "on" })
                toast.success(`Saved "${name}"`)
                setDialog(null)
              })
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
                placeholder={placeholder}
                aria-invalid={save.error !== null}
                aria-describedby={save.error ? "view-error" : undefined}
              />
            </div>
            {mayHaveDefault ? (
              <Label className="font-normal">
                <Checkbox name="default" />
                Open this {what} with these filters
              </Label>
            ) : null}
            {mayHaveDefault && defaultNote ? <p className="text-sm text-muted-foreground">{defaultNote}</p> : null}
            {save.error ? (
              <p id="view-error" role="alert" className="text-sm text-destructive">
                {save.error}
              </p>
            ) : null}
            <DialogFooter>
              <Button type="button" variant="outline" disabled={save.busy} onClick={() => setDialog(null)}>
                Cancel
              </Button>
              <Button type="submit" loading={save.busy} loadingText="Saving">
                Save view
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <Dialog open={dialog === "manage"} onOpenChange={(open) => !open && setDialog(null)}>
        <DialogContent onCloseAutoFocus={backToTrigger}>
          <DialogHeader>
            <DialogTitle>Your views</DialogTitle>
            <DialogDescription>
              {mayHaveDefault ? `The default opens by itself when you come to this ${what}.` : "This list always opens with every report."}
              {defaultNote ? ` ${defaultNote}` : ""}
            </DialogDescription>
          </DialogHeader>
          <ul className="max-h-[60dvh] divide-y overflow-y-auto">
            {views.map((view) => (
              <ViewRow key={view.id} view={view} mayHaveDefault={mayHaveDefault} onChange={onChange} onDelete={onDelete} />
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
  onChange,
  onDelete,
}: {
  view: SavedViewDto
  mayHaveDefault: boolean
  onChange: (view: SavedViewDto, input: SavedViewUpdateInput) => Promise<unknown>
  onDelete: (view: SavedViewDto) => Promise<unknown>
}) {
  const [mode, setMode] = React.useState<"rename" | "delete" | null>(null)
  const { busy, run } = useRequest()
  const change = (work: () => Promise<unknown>) =>
    void run(async () => {
      try {
        await work()
        setMode(null)
      } catch (error) {
        toast.error(messageOf(error))
      }
    })

  if (mode === "rename") {
    return (
      <li className="py-2">
        <form
          className="flex flex-wrap items-center gap-2"
          onSubmit={(e) => {
            e.preventDefault()
            const name = String(new FormData(e.currentTarget).get("name")).trim()
            change(() => onChange(view, { name }))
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
          <Button size="sm" variant="destructive" autoFocus disabled={busy} onClick={() => change(() => onDelete(view))}>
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
              onClick={() => change(() => onChange(view, { isDefault: !view.isDefault }))}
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
