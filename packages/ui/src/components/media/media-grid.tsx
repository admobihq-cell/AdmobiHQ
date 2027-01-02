"use client"

import { useEffect, useState } from "react"
import {
  ChevronRight,
  CircleCheck,
  Clock3,
  EllipsisVertical,
  FileImage,
  FileVideo,
  Folder,
  FolderInput,
  Grid2X2,
  List,
  Pencil,
  Search,
  SlidersHorizontal,
  Star,
  Trash2,
  TriangleAlert,
  Upload,
} from "lucide-react"
import {
  MEDIA_ASSET_NAME_MAX,
  MEDIA_FOLDER_NAME_MAX,
  formatBytes,
  formatRelativeTime,
  type MediaAssetDto,
  type MediaFolderDto,
} from "@workspace/ops-contracts"
import type { MediaFilter, MediaListParams, MediaSort } from "@workspace/ops-contracts/customer-paths"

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
import { BlockableButton } from "@workspace/ui/components/account-restriction"
import { Avatar, AvatarFallback } from "@workspace/ui/components/avatar"
import { Badge } from "@workspace/ui/components/badge"
import { Button } from "@workspace/ui/components/button"
import {
  Card,
  CardAction,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@workspace/ui/components/card"
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@workspace/ui/components/dialog"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
} from "@workspace/ui/components/dropdown-menu"
import { Input } from "@workspace/ui/components/input"
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@workspace/ui/components/table"
import { cn } from "@workspace/ui/lib/utils"
import { MediaGridSkeleton, MediaListSkeleton } from "@workspace/ui/components/media/media-skeletons"

/** What the grid needs of a file. Each app's own type adds to it. */
export type MediaFile = Omit<MediaAssetDto, "campaigns" | "status" | "source">

export type MediaView = "grid" | "list"

const FILTERS: { value: MediaFilter; label: string; heading: string }[] = [
  { value: "all", label: "All files", heading: "All files" },
  { value: "starred", label: "Starred", heading: "Starred" },
  { value: "image", label: "Images", heading: "Images" },
  { value: "video", label: "Videos", heading: "Videos" },
  { value: "used", label: "Used", heading: "Used" },
  { value: "unused", label: "Unused", heading: "Not used yet" },
]

const SORTS: { value: MediaSort; label: string }[] = [
  { value: "newest", label: "Newest first" },
  { value: "name", label: "Name" },
  { value: "size", label: "File size" },
]

/** Whether a picker's job can use a file, and the words for it. */
export type MediaCheck = { level: "ok" | "warn" | "fail"; label: string; why?: string }

/** Present when the grid is a picker. */
export type MediaPick<T extends MediaFile> = {
  check: (asset: T) => MediaCheck
  /** Files already where this one would go. */
  addedIds: number[]
  /** File currently being added, so its button can show progress. */
  pendingId: number | null
  onSelect: (asset: T) => void
}

/** A change the app makes. TanStack's mutations fit. */
type Change<V> = {
  isPending: boolean
  mutate: (variables: V, options?: { onSuccess?: () => void }) => void
}

/** What an app gives the grid: its data, and its words where they differ. */
export type MediaGridSource<T extends MediaFile> = {
  /** The list `browser.params` asks for. */
  list: {
    data?: { items: T[]; total: number; page: number; totalPages: number }
    isPending: boolean
    error: Error | null
    refetch: () => unknown
  }
  rename: Change<{ id: number; name: string }>
  move: Change<{ id: number; folderId: number | null }>
  remove: Change<number>
  star: Change<{ id: number; starred: boolean }>
  renameFolder: Change<{ id: number; name: string }>
  removeFolder: Change<number>
  /** The heading above the "Used" filter's files. */
  usedHeading: string
  /** Shown while there are no files at all. */
  emptyText: string
  /** Who loses a deleted file: "everyone in your organization". */
  everyone: string
  countUses: (asset: T) => number
  /** Why a file can't be deleted now, or null. */
  inUse?: (asset: T) => string | null
  /** Said instead of the usual text before a file is deleted. */
  deleteText?: (asset: T) => string
  preview: (asset: T, options: { lazy: boolean; className: string }) => React.ReactNode
  /** One more entry in a file's menu. */
  extraAction?: { label: string; icon: React.ReactNode; onSelect: (asset: T) => void }
}

/** "PNG", "JPG", "MP4" — what an advertiser calls the file, not its mime type. */
function typeLabel(asset: MediaFile): string {
  const subtype = asset.content_type.split("/")[1] ?? asset.resource_type
  return (subtype === "jpeg" ? "jpg" : subtype).toUpperCase()
}

function specLine(asset: MediaFile): string {
  const parts: string[] = []
  if (asset.width && asset.height) parts.push(`${asset.width} × ${asset.height}`)
  if (asset.duration_seconds) parts.push(`${Number(asset.duration_seconds).toFixed(1)}s`)
  return parts.join(", ")
}

function usageLabel(count: number): string | null {
  return count === 0 ? null : `Used in ${count}`
}

function uploadedLine(asset: MediaFile): string {
  const when = formatRelativeTime(asset.created_at).replace(/^(Just now|Yesterday)$/, (word) =>
    word.toLowerCase(),
  )
  return `Uploaded ${when}${asset.created_by_name ? ` by ${asset.created_by_name}` : ""}`
}

function initials(name: string): string {
  const words = name.trim().split(/\s+/)
  const letters = words.length > 1 ? words[0]![0]! + words[1]![0]! : name.slice(0, 2)
  return letters.toUpperCase()
}

function CheckBadge({ check: { level, label } }: { check: MediaCheck }) {
  if (level === "ok") {
    return (
      <Badge variant="secondary">
        <CircleCheck aria-hidden />
        {label}
      </Badge>
    )
  }
  return (
    <Badge variant={level === "warn" ? "outline" : "destructive"}>
      <TriangleAlert aria-hidden />
      {label}
    </Badge>
  )
}

/** Names a new file or folder, or renames one. The form mounts with the dialog
 * so each opening starts from `initial`. */
export function NameDialog({
  open,
  title,
  label,
  initial = "",
  maxLength,
  submitLabel,
  pending,
  onSubmit,
  onClose,
}: {
  open: boolean
  title: string
  label: string
  initial?: string
  maxLength: number
  submitLabel: string
  pending: boolean
  onSubmit: (name: string) => void
  onClose: () => void
}) {
  return (
    <Dialog open={open} onOpenChange={(next) => !next && onClose()}>
      <DialogContent className="sm:max-w-sm">
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
        </DialogHeader>
        <NameForm
          label={label}
          initial={initial}
          maxLength={maxLength}
          submitLabel={submitLabel}
          pending={pending}
          onSubmit={onSubmit}
          onClose={onClose}
        />
      </DialogContent>
    </Dialog>
  )
}

function NameForm({
  label,
  initial,
  maxLength,
  submitLabel,
  pending,
  onSubmit,
  onClose,
}: {
  label: string
  initial: string
  maxLength: number
  submitLabel: string
  pending: boolean
  onSubmit: (name: string) => void
  onClose: () => void
}) {
  const [value, setValue] = useState(initial)
  return (
    <form
      className="space-y-4"
      onSubmit={(event) => {
        event.preventDefault()
        if (value.trim()) onSubmit(value.trim())
      }}
    >
      <Input
        autoFocus
        value={value}
        maxLength={maxLength}
        onChange={(event) => setValue(event.target.value)}
        aria-label={label}
      />
      <DialogFooter>
        <Button type="button" variant="outline" onClick={onClose}>
          Cancel
        </Button>
        <Button type="submit" loading={pending} disabled={!value.trim()}>
          {submitLabel}
        </Button>
      </DialogFooter>
    </form>
  )
}

function StarButton({
  asset,
  variant,
  className,
  onToggle,
}: {
  asset: MediaFile
  variant: "secondary" | "ghost"
  className?: string
  onToggle: () => void
}) {
  return (
    <Button
      type="button"
      size="icon-sm"
      variant={variant}
      className={className}
      aria-pressed={asset.starred}
      aria-label={asset.starred ? `Unstar ${asset.name}` : `Star ${asset.name}`}
      onClick={onToggle}
    >
      <Star className={cn(asset.starred && "fill-current")} />
    </Button>
  )
}

function MediaActions({
  asset,
  folders,
  extra,
  onRename,
  onMove,
  onDelete,
}: {
  asset: MediaFile
  folders: MediaFolderDto[]
  extra?: { label: string; icon: React.ReactNode; onSelect: () => void }
  onRename: () => void
  onMove: (folderId: number | null) => void
  onDelete: () => void
}) {
  return (
    // Not modal: a modal menu would still hold the page's pointer lock when
    // Rename or Delete opens its dialog.
    <DropdownMenu modal={false}>
      <DropdownMenuTrigger asChild>
        <Button
          type="button"
          size="icon-sm"
          variant="ghost"
          aria-label={`Actions for ${asset.name}`}
        >
          <EllipsisVertical />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-44">
        <DropdownMenuItem onSelect={onRename}>
          <Pencil aria-hidden />
          Rename
        </DropdownMenuItem>
        {extra ? (
          <DropdownMenuItem onSelect={extra.onSelect}>
            {extra.icon}
            {extra.label}
          </DropdownMenuItem>
        ) : null}
        {folders.length > 0 ? (
          <DropdownMenuSub>
            <DropdownMenuSubTrigger>
              <FolderInput aria-hidden />
              Move to folder
            </DropdownMenuSubTrigger>
            <DropdownMenuSubContent className="max-h-72 overflow-y-auto">
              <DropdownMenuRadioGroup
                value={String(asset.folder_id ?? "none")}
                onValueChange={(value) => onMove(value === "none" ? null : Number(value))}
              >
                <DropdownMenuRadioItem value="none">No folder</DropdownMenuRadioItem>
                {folders.map((folder) => (
                  <DropdownMenuRadioItem key={folder.id} value={String(folder.id)}>
                    {folder.name}
                  </DropdownMenuRadioItem>
                ))}
              </DropdownMenuRadioGroup>
            </DropdownMenuSubContent>
          </DropdownMenuSub>
        ) : null}
        <DropdownMenuItem variant="destructive" onSelect={onDelete}>
          <Trash2 aria-hidden />
          Delete
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

function FolderCard({
  folder,
  onOpen,
  onRename,
  onDelete,
}: {
  folder: MediaFolderDto
  onOpen: () => void
  /** Both omitted when the person can't manage folders. */
  onRename?: () => void
  onDelete?: () => void
}) {
  return (
    <Card size="sm" className="relative transition-colors hover:bg-muted/30">
      <CardHeader>
        <div className="flex min-w-0 items-center gap-3">
          <span className="flex size-10 shrink-0 items-center justify-center rounded-lg bg-muted/50">
            <Folder className="size-5 text-muted-foreground" strokeWidth={1.75} aria-hidden />
          </span>
          <div className="min-w-0">
            <CardTitle className="truncate">
              {/* The stretched ::after makes the whole card the target. */}
              <button
                type="button"
                onClick={onOpen}
                title={folder.name}
                className="max-w-full truncate rounded-sm text-left outline-none after:absolute after:inset-0 after:rounded-lg focus-visible:after:ring-2 focus-visible:after:ring-ring"
              >
                {folder.name}
              </button>
            </CardTitle>
            <CardDescription className="text-xs tabular-nums">
              {folder.file_count} {folder.file_count === 1 ? "file" : "files"}
            </CardDescription>
          </div>
        </div>
        {onRename && onDelete ? (
          <CardAction className="relative">
            <DropdownMenu modal={false}>
              <DropdownMenuTrigger asChild>
                <Button
                  type="button"
                  size="icon-sm"
                  variant="ghost"
                  aria-label={`Actions for folder ${folder.name}`}
                >
                  <EllipsisVertical />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-36">
                <DropdownMenuItem onSelect={onRename}>
                  <Pencil aria-hidden />
                  Rename
                </DropdownMenuItem>
                <DropdownMenuItem variant="destructive" onSelect={onDelete}>
                  <Trash2 aria-hidden />
                  Delete
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </CardAction>
        ) : null}
      </CardHeader>
      <CardContent className="flex items-center justify-between gap-3 text-xs text-muted-foreground tabular-nums">
        <span className="flex min-w-0 items-center gap-1.5">
          <Clock3 className="size-3.5 shrink-0" aria-hidden />
          <span className="truncate">Updated {formatRelativeTime(folder.updated_at)}</span>
        </span>
        <span className="shrink-0">{formatBytes(folder.size_bytes)}</span>
      </CardContent>
    </Card>
  )
}

function MediaCard<T extends MediaFile>({
  asset,
  countUses,
  preview,
  selection,
  actions,
  onToggleStar,
}: {
  asset: T
  countUses: number
  preview: MediaGridSource<T>["preview"]
  selection?: MediaPick<T>
  actions: React.ReactNode
  onToggleStar: () => void
}) {
  const check = selection?.check(asset)
  const alreadyAdded = selection?.addedIds.includes(asset.id) ?? false
  const usage = usageLabel(countUses)
  const spec = specLine(asset)

  return (
    <Card size="sm" className="group/file">
      <CardContent>
        <div className="relative flex h-40 flex-col gap-2 rounded-lg bg-muted/50 p-3">
          <div className="min-h-0 flex-1">
            {preview(asset, { lazy: asset.resource_type === "video", className: "h-full" })}
          </div>
          <div className="flex items-center justify-between gap-3 text-xs text-muted-foreground tabular-nums">
            <span className="flex min-w-0 gap-2">
              <span>{typeLabel(asset)}</span>
              {spec ? <span className="truncate">{spec}</span> : null}
            </span>
            <span className="shrink-0">{formatBytes(asset.size_bytes)}</span>
          </div>
          {usage ? (
            // Lets a click on that corner of the image still open the preview.
            <Badge variant="secondary" className="pointer-events-none absolute top-2 left-2">
              {usage}
            </Badge>
          ) : null}
          {selection ? null : (
            <StarButton
              asset={asset}
              variant="secondary"
              onToggle={onToggleStar}
              className={cn(
                "absolute top-2 right-2 opacity-0 group-hover/file:opacity-100 focus-visible:opacity-100 pointer-coarse:opacity-100",
                asset.starred && "opacity-100",
              )}
            />
          )}
        </div>
      </CardContent>

      <CardHeader>
        <CardTitle className="min-w-0 truncate" title={asset.name}>
          {asset.name}
        </CardTitle>
        <CardDescription className="min-w-0 truncate">{uploadedLine(asset)}</CardDescription>
        {actions ? <CardAction>{actions}</CardAction> : null}
      </CardHeader>

      {selection && check ? (
        <CardContent className="mt-auto flex flex-col items-start gap-2">
          <CheckBadge check={check} />
          {check.why ? <p className="text-xs text-muted-foreground">{check.why}</p> : null}
          <Button
            type="button"
            size="sm"
            className="w-full"
            disabled={check.level === "fail" || alreadyAdded || selection.pendingId != null}
            loading={selection.pendingId === asset.id}
            onClick={() => selection.onSelect(asset)}
          >
            {alreadyAdded ? "Already added" : "Use this file"}
          </Button>
        </CardContent>
      ) : null}
    </Card>
  )
}

function MediaTable<T extends MediaFile>({
  assets,
  countUses,
  actionsFor,
  onToggleStar,
}: {
  assets: T[]
  countUses: (asset: T) => number
  actionsFor: (asset: T) => React.ReactNode
  onToggleStar: (asset: T) => void
}) {
  return (
    <Table>
      <TableHeader>
        <TableRow>
          <TableHead className="pl-0">Name</TableHead>
          <TableHead className="hidden md:table-cell">Uploaded by</TableHead>
          <TableHead className="hidden lg:table-cell">Uploaded</TableHead>
          <TableHead className="hidden xl:table-cell">Dimensions</TableHead>
          <TableHead className="hidden sm:table-cell">Size</TableHead>
          <TableHead className="w-20">
            <span className="sr-only">Actions</span>
          </TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {assets.map((asset) => {
          const FileIcon = asset.resource_type === "video" ? FileVideo : FileImage
          const usage = usageLabel(countUses(asset))
          return (
            <TableRow key={asset.id}>
              <TableCell className="pl-0">
                <div className="flex min-w-0 items-center gap-3">
                  <FileIcon
                    className="size-5 shrink-0 text-muted-foreground"
                    strokeWidth={1.75}
                    aria-hidden
                  />
                  <span className="max-w-72 truncate font-medium" title={asset.name}>
                    {asset.name}
                  </span>
                  {usage ? (
                    <Badge variant="outline" className="hidden xl:inline-flex">
                      {usage}
                    </Badge>
                  ) : null}
                </div>
              </TableCell>
              <TableCell className="hidden md:table-cell">
                {asset.created_by_name ? (
                  <div className="flex items-center gap-2">
                    <Avatar size="sm">
                      <AvatarFallback>{initials(asset.created_by_name)}</AvatarFallback>
                    </Avatar>
                    <span>{asset.created_by_name}</span>
                  </div>
                ) : (
                  <span className="text-muted-foreground">Unknown</span>
                )}
              </TableCell>
              <TableCell className="hidden text-muted-foreground lg:table-cell">
                {formatRelativeTime(asset.created_at)}
              </TableCell>
              <TableCell className="hidden text-muted-foreground tabular-nums xl:table-cell">
                {specLine(asset) || "Unknown"}
              </TableCell>
              <TableCell className="hidden text-muted-foreground tabular-nums sm:table-cell">
                {formatBytes(asset.size_bytes)}
              </TableCell>
              <TableCell>
                <div className="flex items-center justify-end">
                  <StarButton
                    asset={asset}
                    variant="ghost"
                    onToggle={() => onToggleStar(asset)}
                  />
                  {actionsFor(asset)}
                </div>
              </TableCell>
            </TableRow>
          )
        })}
      </TableBody>
    </Table>
  )
}

function ViewToggle({
  view,
  onChange,
}: {
  view: MediaView
  onChange: (view: MediaView) => void
}) {
  const options = [
    { value: "grid" as const, label: "Grid view", icon: Grid2X2 },
    { value: "list" as const, label: "List view", icon: List },
  ]

  return (
    <div
      role="group"
      aria-label="File layout"
      className="inline-flex shrink-0 divide-x divide-border overflow-hidden rounded-lg border border-border"
    >
      {options.map((option) => {
        const active = view === option.value
        const Icon = option.icon
        return (
          <button
            key={option.value}
            type="button"
            aria-pressed={active}
            onClick={() => onChange(option.value)}
            className={cn(
              "inline-flex h-7 items-center gap-1.5 px-2.5 text-[0.8rem] font-medium transition-colors focus-visible:relative focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none",
              active
                ? "bg-muted text-foreground"
                : "text-muted-foreground hover:bg-muted/50 hover:text-foreground",
            )}
          >
            <Icon className="size-3.5" aria-hidden />
            {option.label}
          </button>
        )
      })}
    </div>
  )
}

/** What the person is looking at: search, filter, order, page and folder. `params` goes to the app's list query. */
export function useMediaBrowser(
  folders: MediaFolderDto[] | undefined,
  /** The open folder, when the page keeps it in the URL. Omit `onFolderChange`
   * and the browser tracks it itself, as a picker does. */
  {
    folderId: controlledFolderId = null,
    onFolderChange,
  }: { folderId?: number | null; onFolderChange?: (folderId: number | null) => void } = {},
) {
  const [searchInput, setSearchInput] = useState("")
  const [search, setSearch] = useState("")
  const [filter, setFilter] = useState<MediaFilter>("all")
  const [sort, setSort] = useState<MediaSort>("newest")
  const [page, setPage] = useState(1)
  const [localFolderId, setLocalFolderId] = useState<number | null>(null)

  const requestedFolderId = onFolderChange ? controlledFolderId : localFolderId
  const openFolder = folders?.find((folder) => folder.id === requestedFolderId)
  // A stale ?folder= (deleted, or not ours) falls back to every file.
  const folderId = openFolder || !folders ? requestedFolderId : null

  function changeFolder(next: number | null) {
    setPage(1)
    if (onFolderChange) onFolderChange(next)
    else setLocalFolderId(next)
  }

  // Wait for a pause in typing before asking the API.
  useEffect(() => {
    const timer = setTimeout(() => {
      setSearch(searchInput.trim())
      setPage(1)
    }, 300)
    return () => clearTimeout(timer)
  }, [searchInput])

  const params: MediaListParams = { page, search, filter, sort, folderId }
  return {
    params,
    folders: folders ?? [],
    openFolder,
    changeFolder,
    searchInput,
    setSearchInput,
    setFilter,
    setSort,
    setPage,
  }
}

/**
 * The files of a Media Manager. One component, two uses: the full page (no
 * `selection`: grid or list, with stars, rename, move and delete) and a picker
 * (`selection`: always a grid, with a badge and a "Use this file" button per
 * file). It knows no API: the app passes `source`.
 */
export function MediaGrid<T extends MediaFile>({
  browser,
  source,
  canWrite,
  selection,
  view = "grid",
  onViewChange,
  onUpload,
}: {
  browser: ReturnType<typeof useMediaBrowser>
  source: MediaGridSource<T>
  canWrite: boolean
  selection?: MediaPick<T>
  view?: MediaView
  /** Omit to hide the grid/list toggle. */
  onViewChange?: (view: MediaView) => void
  /** Offered from the empty state. */
  onUpload?: () => void
}) {
  const { params, folders, openFolder, changeFolder, searchInput, setSearchInput, setFilter, setSort, setPage } = browser
  const { page, search, filter, sort, folderId } = params
  const { list, rename, move, remove, star, renameFolder, removeFolder, extraAction } = source

  const [renaming, setRenaming] = useState<T | null>(null)
  const [deleting, setDeleting] = useState<T | null>(null)
  const [renamingFolder, setRenamingFolder] = useState<MediaFolderDto | null>(null)
  const [deletingFolder, setDeletingFolder] = useState<MediaFolderDto | null>(null)

  const data = list.data
  // Deleting or moving the last file on the last page leaves that page empty: step back.
  const lastPage = Math.max(1, data?.totalPages ?? page)
  useEffect(() => {
    if (page > lastPage) setPage(lastPage)
  }, [page, lastPage, setPage])
  const filtering = search !== "" || filter !== "all"
  const heading =
    filter === "used" ? source.usedHeading : FILTERS.find((item) => item.value === filter)?.heading
  const gridColumns = selection ? "sm:grid-cols-2 lg:grid-cols-3" : "sm:grid-cols-2 xl:grid-cols-4"
  const inUse = deleting && source.inUse?.(deleting)

  function actionsFor(asset: T) {
    if (!canWrite) return null
    return (
      <MediaActions
        asset={asset}
        folders={folders}
        extra={extraAction && { ...extraAction, onSelect: () => extraAction.onSelect(asset) }}
        onRename={() => setRenaming(asset)}
        onMove={(next) => move.mutate({ id: asset.id, folderId: next })}
        onDelete={() => setDeleting(asset)}
      />
    )
  }

  function toggleStar(asset: T) {
    star.mutate({ id: asset.id, starred: !asset.starred })
  }

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="relative w-full md:max-w-lg">
          <Search
            className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground"
            aria-hidden
          />
          <Input
            type="search"
            value={searchInput}
            onChange={(event) => setSearchInput(event.target.value)}
            placeholder="Search files…"
            aria-label="Search files by name"
            className="pl-9"
          />
        </div>
        <DropdownMenu modal={false}>
          <DropdownMenuTrigger asChild>
            <Button type="button" variant="outline" size="sm" className="w-fit shrink-0">
              <SlidersHorizontal data-icon="inline-start" />
              Filter &amp; sort
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-44">
            <DropdownMenuGroup>
              <DropdownMenuLabel>Show</DropdownMenuLabel>
              <DropdownMenuRadioGroup
                value={filter}
                onValueChange={(value) => {
                  setFilter(value as MediaFilter)
                  setPage(1)
                }}
              >
                {FILTERS.map((item) => (
                  <DropdownMenuRadioItem key={item.value} value={item.value}>
                    {item.label}
                  </DropdownMenuRadioItem>
                ))}
              </DropdownMenuRadioGroup>
            </DropdownMenuGroup>
            <DropdownMenuSeparator />
            <DropdownMenuGroup>
              <DropdownMenuLabel>Sort by</DropdownMenuLabel>
              <DropdownMenuRadioGroup
                value={sort}
                onValueChange={(value) => {
                  setSort(value as MediaSort)
                  setPage(1)
                }}
              >
                {SORTS.map((item) => (
                  <DropdownMenuRadioItem key={item.value} value={item.value}>
                    {item.label}
                  </DropdownMenuRadioItem>
                ))}
              </DropdownMenuRadioGroup>
            </DropdownMenuGroup>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>

      {folders.length > 0 && folderId == null && !filtering ? (
        <div className="flex flex-col gap-3">
          <div className="flex items-baseline justify-between gap-4">
            <h2 className="text-lg font-medium">Folders</h2>
            <span className="text-sm text-muted-foreground tabular-nums">
              {folders.length} {folders.length === 1 ? "folder" : "folders"}
            </span>
          </div>
          <div className={cn("grid gap-4", gridColumns)}>
            {folders.map((folder) => (
              <FolderCard
                key={folder.id}
                folder={folder}
                onOpen={() => changeFolder(folder.id)}
                onRename={canWrite ? () => setRenamingFolder(folder) : undefined}
                onDelete={canWrite ? () => setDeletingFolder(folder) : undefined}
              />
            ))}
          </div>
        </div>
      ) : null}

      <div className="flex flex-col gap-3">
        <div className="flex items-center justify-between gap-4">
          <div className="flex min-w-0 items-baseline gap-2">
            {openFolder ? (
              <>
                <button
                  type="button"
                  onClick={() => changeFolder(null)}
                  className="shrink-0 rounded-sm text-lg font-medium text-muted-foreground transition-colors hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
                >
                  {heading}
                </button>
                <ChevronRight
                  className="size-4 shrink-0 self-center text-muted-foreground"
                  aria-hidden
                />
                <h2 className="truncate text-lg font-medium">{openFolder.name}</h2>
              </>
            ) : (
              <h2 className="truncate text-lg font-medium">{heading}</h2>
            )}
            {data ? (
              <span className="shrink-0 text-sm text-muted-foreground tabular-nums">
                {data.total} {data.total === 1 ? "file" : "files"}
              </span>
            ) : null}
          </div>
          {onViewChange ? <ViewToggle view={view} onChange={onViewChange} /> : null}
        </div>

        {list.isPending ? (
          view === "list" ? (
            <MediaListSkeleton />
          ) : (
            <MediaGridSkeleton columns={gridColumns} />
          )
        ) : list.error ? (
          <div className="flex flex-col items-center gap-3 rounded-lg border border-dashed bg-muted/20 px-6 py-12 text-center">
            <p className="text-sm font-medium">Couldn&apos;t load your media</p>
            <p className="max-w-sm text-sm text-muted-foreground">{list.error.message}</p>
            <Button type="button" variant="outline" onClick={() => void list.refetch()}>
              Try again
            </Button>
          </div>
        ) : !data || data.items.length === 0 ? (
          <div className="flex flex-col items-center gap-3 rounded-lg border border-dashed bg-muted/20 px-6 py-16 text-center">
            <p className="text-sm font-medium">
              {filtering
                ? "Nothing matches"
                : openFolder
                  ? "This folder is empty"
                  : "No files yet"}
            </p>
            <p className="max-w-sm text-sm text-muted-foreground">
              {filtering
                ? "Try another search or filter."
                : openFolder
                  ? "Upload here, or move files in from their menu."
                  : source.emptyText}
            </p>
            {!filtering && onUpload ? (
              <BlockableButton type="button" onClick={onUpload}>
                <Upload data-icon="inline-start" />
                Upload
              </BlockableButton>
            ) : null}
          </div>
        ) : view === "list" && !selection ? (
          <MediaTable
            assets={data.items}
            countUses={source.countUses}
            actionsFor={actionsFor}
            onToggleStar={toggleStar}
          />
        ) : (
          <div className={cn("grid gap-4", gridColumns)}>
            {data.items.map((asset) => (
              <MediaCard
                key={asset.id}
                asset={asset}
                countUses={source.countUses(asset)}
                preview={source.preview}
                selection={selection}
                actions={actionsFor(asset)}
                onToggleStar={() => toggleStar(asset)}
              />
            ))}
          </div>
        )}
      </div>

      {data && data.totalPages > 1 ? (
        <div className="flex items-center justify-between gap-3 text-sm">
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={page <= 1}
            onClick={() => setPage(page - 1)}
          >
            Previous
          </Button>
          <span className="text-muted-foreground">
            Page {data.page} of {data.totalPages}
          </span>
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={page >= data.totalPages}
            onClick={() => setPage(page + 1)}
          >
            Next
          </Button>
        </div>
      ) : null}

      <NameDialog
        open={renaming != null}
        title="Rename file"
        label="File name"
        initial={renaming?.name}
        maxLength={MEDIA_ASSET_NAME_MAX}
        submitLabel="Save"
        pending={rename.isPending}
        onSubmit={(name) => {
          if (!renaming) return
          rename.mutate({ id: renaming.id, name }, { onSuccess: () => setRenaming(null) })
        }}
        onClose={() => setRenaming(null)}
      />

      <NameDialog
        open={renamingFolder != null}
        title="Rename folder"
        label="Folder name"
        initial={renamingFolder?.name}
        maxLength={MEDIA_FOLDER_NAME_MAX}
        submitLabel="Save"
        pending={renameFolder.isPending}
        onSubmit={(name) => {
          if (!renamingFolder) return
          renameFolder.mutate(
            { id: renamingFolder.id, name },
            { onSuccess: () => setRenamingFolder(null) },
          )
        }}
        onClose={() => setRenamingFolder(null)}
      />

      <AlertDialog
        open={deletingFolder != null}
        onOpenChange={(open) => !open && setDeletingFolder(null)}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete this folder?</AlertDialogTitle>
            <AlertDialogDescription>
              &ldquo;{deletingFolder?.name}&rdquo; will be deleted for {source.everyone}. The files inside stay in Media Manager.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              variant="destructive"
              onClick={() => {
                if (deletingFolder) removeFolder.mutate(deletingFolder.id)
              }}
            >
              Delete folder
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <AlertDialog open={deleting != null} onOpenChange={(open) => !open && setDeleting(null)}>
        <AlertDialogContent>
          {inUse ? (
            <>
              <AlertDialogHeader>
                <AlertDialogTitle>This file is in use</AlertDialogTitle>
                <AlertDialogDescription>{inUse}</AlertDialogDescription>
              </AlertDialogHeader>
              <AlertDialogFooter>
                <AlertDialogCancel>Close</AlertDialogCancel>
              </AlertDialogFooter>
            </>
          ) : (
            <>
              <AlertDialogHeader>
                <AlertDialogTitle>Delete this file?</AlertDialogTitle>
                <AlertDialogDescription>
                  {deleting && source.deleteText ? (
                    source.deleteText(deleting)
                  ) : (
                    <>
                      &ldquo;{deleting?.name}&rdquo; will be removed from Media Manager for{" "}
                      {source.everyone}. This can&apos;t be undone.
                    </>
                  )}
                </AlertDialogDescription>
              </AlertDialogHeader>
              <AlertDialogFooter>
                <AlertDialogCancel>Cancel</AlertDialogCancel>
                <AlertDialogAction
                  variant="destructive"
                  onClick={() => {
                    if (deleting) remove.mutate(deleting.id)
                  }}
                >
                  Delete
                </AlertDialogAction>
              </AlertDialogFooter>
            </>
          )}
        </AlertDialogContent>
      </AlertDialog>
    </div>
  )
}
