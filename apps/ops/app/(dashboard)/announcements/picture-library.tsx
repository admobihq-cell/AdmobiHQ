"use client"

import { useState } from "react"
import { keepPreviousData, useInfiniteQuery, useMutation, useQueryClient } from "@tanstack/react-query"
import { ImageOff, Pencil, Plus, Search, Trash2 } from "lucide-react"

import { removePictureNote, type OpsPictureDto } from "@workspace/ops-contracts"
import { formatApiError } from "@workspace/ops-api-client"

import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@workspace/ui/components/alert-dialog"
import { ApiErrorBanner } from "@workspace/ui/components/api-error-banner"
import { Button } from "@workspace/ui/components/button"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@workspace/ui/components/dialog"
import { Input } from "@workspace/ui/components/input"
import { Skeleton } from "@workspace/ui/components/skeleton"
import { Tooltip, TooltipContent, TooltipTrigger } from "@workspace/ui/components/tooltip"
import { cn } from "@workspace/ui/lib/utils"

import { formatDate } from "@/lib/format"
import { useOpsClient } from "@/lib/ops-client"
import { useDebouncedValue } from "@/lib/use-debounced-value"

import { PICTURE_UPLOAD, PictureUpload, PictureWords, PICTURES_KEY } from "./picture-upload"

/** A picture that can't be loaded leaves its name and description, not a broken frame. */
export function Picture({ src, alt, className }: { src: string; alt: string; className?: string }) {
  const [brokenSrc, setBrokenSrc] = useState<string | null>(null)
  return brokenSrc === src ? (
    <span role="img" aria-label={alt} className={cn("flex aspect-[2/1] items-center justify-center bg-muted text-muted-foreground", className)}>
      <ImageOff className="size-4" aria-hidden />
    </span>
  ) : (
    // eslint-disable-next-line @next/next/no-img-element -- already small, and served from the public store
    <img src={src} alt={alt} loading="lazy" onError={() => setBrokenSrc(src)} className={cn("aspect-[2/1] bg-muted object-cover", className)} />
  )
}

/** The pictures, newest first, with search. `children` is what goes under each one's picture. */
export function PictureGrid({ onAdd, children }: { onAdd: () => void; children: (picture: OpsPictureDto) => React.ReactNode }) {
  const client = useOpsClient()
  const [text, setText] = useState("")
  const search = useDebouncedValue(text.trim(), 250)
  const query = useInfiniteQuery({
    queryKey: [...PICTURES_KEY, search],
    queryFn: ({ pageParam }) => client.pictures.list({ page: pageParam, search: search || undefined }),
    initialPageParam: 1,
    getNextPageParam: (last) => (last.page < last.totalPages ? last.page + 1 : undefined),
    placeholderData: keepPreviousData,
  })
  // A picture added while paging moves the rest along, so one can come twice.
  const items = [...new Map(query.data?.pages.flatMap((page) => page.items).map((picture) => [picture.id, picture])).values()]

  return (
    <div className="flex flex-col gap-4">
      <div className="flex items-center gap-2">
        <div className="relative min-w-0 flex-1 sm:max-w-xs">
          <Search className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
          <Input
            type="search"
            value={text}
            onChange={(e) => setText(e.target.value)}
            // Over a message's own form, Enter must not send it.
            onKeyDown={(e) => e.key === "Enter" && e.preventDefault()}
            placeholder="Name or description"
            aria-label="Search pictures"
            className="pl-8"
          />
        </div>
        <Button type="button" variant="outline" className="ml-auto" onClick={onAdd}>
          <Plus data-icon="inline-start" />
          Add a picture
        </Button>
      </div>

      {query.isError ? <ApiErrorBanner message={formatApiError(query.error)} onRetry={() => void query.refetch()} /> : null}
      {query.isPending ? (
        <div className="grid grid-cols-2 gap-4 sm:grid-cols-3" role="status" aria-label="Loading pictures">
          {Array.from({ length: 6 }, (_, i) => (
            <Skeleton key={i} className="aspect-[2/1] w-full" />
          ))}
        </div>
      ) : items.length > 0 ? (
        <ul className={cn("grid grid-cols-2 gap-x-4 gap-y-5 sm:grid-cols-3", query.isPlaceholderData && "opacity-60")}>
          {items.map((picture) => (
            <li key={picture.id} className="min-w-0">
              {children(picture)}
            </li>
          ))}
        </ul>
      ) : query.isError ? null : (
        <div className="rounded-lg border border-dashed px-4 py-10 text-center">
          <p className="text-sm font-medium">{search ? "No picture matches this search." : "No pictures yet."}</p>
          <p className="mt-1 text-xs text-muted-foreground">{search ? "Try other words." : "Add one to use it in announcements and holiday greetings."}</p>
        </div>
      )}
      {query.hasNextPage ? (
        <Button type="button" variant="outline" className="self-center" loading={query.isFetchingNextPage} loadingText="Loading…" onClick={() => void query.fetchNextPage()}>
          Show more
        </Button>
      ) : null}
    </div>
  )
}

/** The library itself: add, rename, describe and remove pictures. */
export function PictureLibraryPanel() {
  const queryClient = useQueryClient()
  const [adding, setAdding] = useState(false)
  const [editing, setEditing] = useState<OpsPictureDto | null>(null)
  const [removing, setRemoving] = useState<OpsPictureDto | null>(null)

  return (
    <>
      <PictureGrid onAdd={() => setAdding(true)}>
        {(picture) => (
          <>
            <Picture src={picture.url} alt={picture.alt} className="w-full rounded-lg border" />
            <div className="mt-2 flex items-start gap-1">
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-medium" title={picture.name}>
                  {picture.name}
                </p>
                <p className="line-clamp-2 text-xs text-muted-foreground">{picture.alt}</p>
                <p className="mt-0.5 text-xs text-muted-foreground">
                  {picture.used_by.length > 0 ? `Used for ${picture.used_by.join(", ")}` : `Added ${formatDate(picture.created_at)}`}
                </p>
              </div>
              {[
                { label: "Edit", Icon: Pencil, onClick: () => setEditing(picture) },
                { label: "Remove", Icon: Trash2, onClick: () => setRemoving(picture) },
              ].map(({ label, Icon, onClick }) => (
                <Tooltip key={label}>
                  <TooltipTrigger asChild>
                    <Button variant="ghost" size="icon-sm" aria-label={`${label} ${picture.name}`} onClick={onClick}>
                      <Icon />
                    </Button>
                  </TooltipTrigger>
                  <TooltipContent>{label}</TooltipContent>
                </Tooltip>
              ))}
            </div>
          </>
        )}
      </PictureGrid>

      <Dialog open={adding} onOpenChange={(open) => !queryClient.isMutating(PICTURE_UPLOAD) && setAdding(open)}>
        <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>Add a picture</DialogTitle>
            <DialogDescription>Everyone who can send announcements can use it.</DialogDescription>
          </DialogHeader>
          <PictureUpload onSaved={() => setAdding(false)} onCancel={() => setAdding(false)} />
        </DialogContent>
      </Dialog>
      {editing ? <EditPicture picture={editing} onClose={() => setEditing(null)} /> : null}
      {removing ? <RemovePicture picture={removing} onClose={() => setRemoving(null)} /> : null}
    </>
  )
}

function EditPicture({ picture, onClose }: { picture: OpsPictureDto; onClose: () => void }) {
  const client = useOpsClient()
  const queryClient = useQueryClient()
  const [name, setName] = useState(picture.name)
  const [alt, setAlt] = useState(picture.alt)
  const save = useMutation({
    mutationFn: () => client.pictures.update(picture.id, { name: name.trim(), alt: alt.trim() }),
    onSuccess: onClose,
    onSettled: () => void queryClient.invalidateQueries({ queryKey: PICTURES_KEY }),
  })
  return (
    <Dialog open onOpenChange={(open) => !open && !save.isPending && onClose()}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Edit picture</DialogTitle>
          <DialogDescription>Messages already sent keep the description they went out with.</DialogDescription>
        </DialogHeader>
        <form
          className="flex flex-col gap-5"
          onSubmit={(e) => {
            e.preventDefault()
            if (!save.isPending && name.trim() && alt.trim()) save.mutate()
          }}
        >
          <Picture src={picture.url} alt={picture.alt} className="w-full rounded-lg border" />
          <PictureWords name={name} alt={alt} onName={setName} onAlt={setAlt} />
          {save.isError ? (
            <p role="alert" className="text-sm text-destructive">
              {formatApiError(save.error)}
            </p>
          ) : null}
          <DialogFooter>
            <Button type="button" variant="outline" disabled={save.isPending} onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" disabled={!name.trim() || !alt.trim()} loading={save.isPending} loadingText="Saving…">
              Save changes
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}

function RemovePicture({ picture, onClose }: { picture: OpsPictureDto; onClose: () => void }) {
  const client = useOpsClient()
  const queryClient = useQueryClient()
  const remove = useMutation({
    mutationFn: () => client.pictures.remove(picture.id),
    onSuccess: onClose,
    onSettled: () => void queryClient.invalidateQueries({ queryKey: PICTURES_KEY }),
  })
  return (
    <AlertDialog open onOpenChange={(open) => !open && !remove.isPending && onClose()}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Remove &ldquo;{picture.name}&rdquo;?</AlertDialogTitle>
          <AlertDialogDescription>{removePictureNote(picture)}</AlertDialogDescription>
        </AlertDialogHeader>
        {remove.isError ? (
          <p role="alert" className="text-sm text-destructive">
            {formatApiError(remove.error)}
          </p>
        ) : null}
        <AlertDialogFooter>
          <AlertDialogCancel disabled={remove.isPending}>Cancel</AlertDialogCancel>
          <AlertDialogAction
            disabled={remove.isPending}
            onClick={(e) => {
              e.preventDefault()
              remove.mutate()
            }}
          >
            {remove.isPending ? "Removing…" : "Remove"}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )
}
