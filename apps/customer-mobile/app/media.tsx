import { useLocalSearchParams, useRouter } from "expo-router"
import { useEffect, useState } from "react"
import { Alert, Pressable, View } from "react-native"
import {
  Button,
  Card,
  Divided,
  EmptyState,
  GAP,
  Icon,
  IconButton,
  LoadError,
  Row,
  Screen,
  Sheet,
  StackHeader,
  Text,
  TourTarget,
  radii,
  type,
  useUi,
  useBlockedReason,
} from "@workspace/mobile-ui"
import { MEDIA_ASSET_NAME_MAX, MEDIA_FOLDER_NAME_MAX, formatBytes, type MediaAssetDto, type MediaFolderDto } from "@workspace/ops-contracts"
import type { MediaFilter, MediaSort } from "@workspace/ops-contracts/customer-paths"

import { OrgNotice } from "@/components/account-gate"
import { SkeletonMediaGrid } from "@/components/app/skeleton"
import { ArtworkPreview } from "@/components/media/artwork-viewer"
import { MediaImage } from "@/components/media/media-image"
import { ChipRow } from "@/components/ui/chip-row"
import { Field } from "@/components/ui/field"
import { SearchField } from "@/components/ui/search-field"
import { mediaFileUrl } from "@/lib/media-client"
import { formatRelativeTime } from "@/lib/notifications-data"
import { pickCreatives } from "@/lib/pick-creative"
import { formatCampaignError } from "@/lib/use-campaigns"
import { useDebounced } from "@/lib/use-debounced"
import {
  useCreateMediaFolder,
  useDeleteMedia,
  useDeleteMediaFolder,
  useMedia,
  useMediaFolders,
  useMoveMedia,
  useRenameMedia,
  useRenameMediaFolder,
  useToggleMediaStar,
  useUploadMedia,
} from "@/lib/use-media"
import { useOrgPermissions } from "@/lib/use-org"
import { useStored } from "@/lib/use-stored"

const FILTERS: { value: MediaFilter; label: string }[] = [
  { value: "all", label: "All files" },
  { value: "starred", label: "Starred" },
  { value: "image", label: "Images" },
  { value: "video", label: "Videos" },
  { value: "used", label: "Used" },
  { value: "unused", label: "Unused" },
]
const SORTS: { value: MediaSort; label: string }[] = [
  { value: "newest", label: "Newest first" },
  { value: "name", label: "Name" },
  { value: "size", label: "File size" },
]

type Naming = { title: string; label: string; initial: string; max: number; save: (name: string) => Promise<unknown> }

/** Names a new folder, or renames a folder or file. */
function NameSheet({ naming, onClose }: { naming: Naming; onClose: () => void }) {
  const [name, setName] = useState(naming.initial)
  const [busy, setBusy] = useState(false)
  const [problem, setProblem] = useState<string | null>(null)
  async function save() {
    setBusy(true)
    setProblem(null)
    try {
      await naming.save(name.trim())
      onClose()
    } catch (err) {
      setProblem(formatCampaignError(err))
      setBusy(false)
    }
  }
  return (
    <Sheet
      visible
      onClose={onClose}
      title={naming.title}
      footer={<Button label="Save" loading={busy} disabled={!name.trim() || name.trim() === naming.initial} onPress={() => void save()} />}
    >
      <Field label={naming.label} value={name} onChangeText={setName} maxLength={naming.max} autoFocus problem={problem} />
    </Sheet>
  )
}

function AssetSheet({
  asset,
  folders,
  canWrite,
  onClose,
  onRename,
}: {
  asset: MediaAssetDto
  folders: MediaFolderDto[]
  canWrite: boolean
  onClose: () => void
  onRename: () => void
}) {
  const ui = useUi()
  const router = useRouter()
  const star = useToggleMediaStar()
  const move = useMoveMedia()
  const remove = useDeleteMedia()
  const [moving, setMoving] = useState(false)
  const [starred, setStarred] = useState(asset.starred)
  const error = move.error ?? remove.error

  const confirmDelete = () =>
    Alert.alert(`Delete ${asset.name}?`, "It will be removed from your library for good.", [
      { text: "Cancel", style: "cancel" },
      { text: "Delete", style: "destructive", onPress: () => remove.mutate(asset.id, { onSuccess: onClose }) },
    ])
  const facts = [
    asset.width && asset.height ? `${asset.width} × ${asset.height}` : null,
    asset.duration_seconds ? `${Number(asset.duration_seconds).toFixed(1)}s` : null,
    formatBytes(asset.size_bytes),
  ]

  return (
    <Sheet visible onClose={onClose} title={moving ? "Move to folder" : asset.name}>
      {error ? <LoadError message={formatCampaignError(error)} /> : null}
      {moving ? (
        <Card flush>
          <Divided>
            {[{ id: null, name: "No folder" }, ...folders].map((f) => (
              <Row
                key={f.id ?? "none"}
                title={f.name}
                trailing={asset.folder_id === f.id ? <Icon name="check" /> : <View />}
                onPress={() => move.mutate({ id: asset.id, folderId: f.id }, { onSuccess: onClose })}
              />
            ))}
          </Divided>
        </Card>
      ) : (
        <>
          <ArtworkPreview
            uri={mediaFileUrl(asset.id)}
            label={asset.name}
            isVideo={asset.resource_type === "video"}
            style={{ width: "100%", height: 180, borderRadius: radii.card }}
          />
          <View style={{ gap: 2 }}>
            <Text style={type.label}>{facts.filter(Boolean).join(" · ")}</Text>
            <Text style={{ ...type.meta, color: ui.muted }}>
              Uploaded {formatRelativeTime(asset.created_at).replace(/^(Just now|Yesterday)$/, (w) => w.toLowerCase())}
              {asset.created_by_name ? ` by ${asset.created_by_name}` : ""}
            </Text>
          </View>
          <Card flush>
            <Divided inset={66}>
              <Row
                icon="star"
                title={starred ? "Remove star" : "Add star"}
                trailing={<View />}
                onPress={() => {
                  setStarred(!starred)
                  star.mutate({ id: asset.id, starred: !starred }, { onError: () => setStarred(starred) })
                }}
              />
              {canWrite ? <Row icon="edit-2" title="Rename" onPress={onRename} /> : null}
              {canWrite && folders.length > 0 ? <Row icon="folder" title="Move to folder" onPress={() => setMoving(true)} /> : null}
              {canWrite ? <Row icon="trash-2" title={remove.isPending ? "Deleting…" : "Delete"} trailing={<View />} onPress={confirmDelete} /> : null}
            </Divided>
          </Card>
          {asset.campaigns.length > 0 ? (
            <Card flush>
              <Divided inset={66}>
                {asset.campaigns.map((c) => (
                  <Row
                    key={c.id}
                    icon="volume-2"
                    title={c.name}
                    detail="Uses this file"
                    onPress={() => {
                      onClose()
                      router.push(`/campaigns/${c.id}`)
                    }}
                  />
                ))}
              </Divided>
            </Card>
          ) : null}
        </>
      )}
    </Sheet>
  )
}

/**
 * The Media Library: the same files, folders, stars and rules as the web's /media. A folder is this
 * screen again with `?folder=3`, so going back leaves the folder like any other screen.
 */
export default function MediaScreen() {
  const ui = useUi()
  const router = useRouter()
  const { can, isLoading: orgLoading } = useOrgPermissions()
  const canRead = can("media:read")
  const canWrite = useBlockedReason() === null && can("media:write")
  const params = useLocalSearchParams<{ folder?: string; add?: string }>()
  const folderId = Number(params.folder) || null
  const [filter, setFilter] = useState<MediaFilter>("all")
  const [sort, setSort] = useState<MediaSort>("newest")
  const [search, setSearch] = useState("")
  const [page, setPage] = useState(1)
  const [selected, setSelected] = useState<MediaAssetDto | null>(null)
  const [naming, setNaming] = useState<Naming | null>(null)
  const [adding, setAdding] = useState(false)
  const [layout, setLayout] = useStored("admobi.media.layout")
  const asList = layout === "list"
  const [sorting, setSorting] = useState(false)
  const [uploading, setUploading] = useState<string | null>(null)
  const [problem, setProblem] = useState<string | null>(null)

  const q = useDebounced(search.trim(), 300)
  const query = useMedia({ page, search: q, filter, sort, folderId }, { enabled: canRead })
  const folders = useMediaFolders({ enabled: canRead })
  const folder = folders.data?.find((f) => f.id === folderId)
  const upload = useUploadMedia()
  const createFolder = useCreateMediaFolder()
  const renameFolder = useRenameMediaFolder()
  const deleteFolder = useDeleteMediaFolder()
  const rename = useRenameMedia()

  const { add } = params
  useEffect(() => {
    if (!add) return
    // iOS drops a sheet opened while the screen is still sliding in.
    const timer = setTimeout(() => setAdding(true), 400)
    return () => clearTimeout(timer)
  }, [add])

  const atTop = !folderId && filter === "all" && !q
  const items = query.data?.items ?? []
  // Deleting or moving the last file on the last page leaves it empty: step back to one that isn't.
  const lastPage = Math.max(1, query.data?.totalPages ?? page)
  if (page > lastPage) setPage(lastPage)

  function reset(update: () => void) {
    update()
    setPage(1)
  }

  const leave = () => (router.canGoBack() ? router.back() : router.replace("/"))

  async function addFiles() {
    setProblem(null)
    const { files, problem: left } = await pickCreatives({ multiple: true })
    const failed: string[] = left ? [left] : []
    for (const [i, file] of files.entries()) {
      setUploading(files.length > 1 ? `Uploading ${i + 1} of ${files.length}…` : "Uploading…")
      try {
        await upload.mutateAsync({ file, folderId })
      } catch (err) {
        failed.push(`${file.name}: ${formatCampaignError(err)}`)
      }
    }
    setUploading(null)
    if (failed.length) setProblem(failed.join("\n"))
  }

  const folderMenu = (f: MediaFolderDto) =>
    Alert.alert(f.name, undefined, [
      {
        text: "Rename",
        onPress: () =>
          setNaming({
            title: "Rename folder",
            label: "Folder name",
            initial: f.name,
            max: MEDIA_FOLDER_NAME_MAX,
            save: (name) => renameFolder.mutateAsync({ id: f.id, name }),
          }),
      },
      {
        text: "Delete folder",
        style: "destructive",
        onPress: () =>
          Alert.alert("Delete this folder?", "Its files stay in your library, outside any folder.", [
            { text: "Cancel", style: "cancel" },
            {
              text: "Delete folder",
              style: "destructive",
              onPress: () =>
                deleteFolder.mutate(f.id, {
                  onSuccess: leave,
                  onError: (err) => setProblem(formatCampaignError(err)),
                }),
            },
          ]),
      },
      { text: "Cancel", style: "cancel" },
    ])

  return (
    <>
      <Screen
        refreshing={query.isRefetching}
        onRefresh={() => {
          void query.refetch()
          void folders.refetch()
        }}
        header={
          <StackHeader
            title={folder?.name ?? (folderId ? "Folder" : "Media library")}
            onBack={leave}
          >
            {folder && canWrite ? <IconButton icon="more-horizontal" label={`Actions for ${folder.name}`} onPress={() => folderMenu(folder)} /> : null}
            {canWrite ? (
              <TourTarget id="media-add">
                <IconButton icon="plus" label="Add files or a folder" onPress={() => setAdding(true)} />
              </TourTarget>
            ) : null}
          </StackHeader>
        }
      >
        <OrgNotice />
        {!orgLoading && !canRead ? (
          <Card>
            <EmptyState icon="lock" title="No library access" detail="Ask your account owner for media access." />
          </Card>
        ) : (
          <>
            <TourTarget id="media-find" style={{ gap: GAP }}>
              <SearchField value={search} onChange={(v) => reset(() => setSearch(v))} placeholder="Search files" label="Search files by name" />
              <ChipRow items={FILTERS} value={filter} onChange={(v) => reset(() => setFilter(v))} />
            </TourTarget>
            {uploading ? (
              <Text style={{ ...type.label, color: ui.muted }} accessibilityLiveRegion="polite">
                {uploading}
              </Text>
            ) : null}
            {problem ? <LoadError message={problem} /> : null}

            {atTop && folders.data?.length ? (
              <Card flush>
                <Divided inset={66}>
                  {folders.data.map((f) => (
                    <Row
                      key={f.id}
                      icon="folder"
                      title={f.name}
                      detail={`${f.file_count} file${f.file_count === 1 ? "" : "s"}`}
                      onPress={() => router.push({ pathname: "/media", params: { folder: f.id } })}
                    />
                  ))}
                </Divided>
              </Card>
            ) : null}

            {query.isError ? <LoadError message={formatCampaignError(query.error)} onRetry={() => void query.refetch()} /> : null}
            {query.isPending ? (
              <SkeletonMediaGrid />
            ) : items.length > 0 ? (
              <>
                <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center" }}>
                  <Text style={{ ...type.label, color: ui.muted }}>
                    {query.data!.total} file{query.data!.total === 1 ? "" : "s"}
                  </Text>
                  <View style={{ flexDirection: "row", alignItems: "center", gap: 4 }}>
                    <Button kind="text" size="medium" label={SORTS.find((s) => s.value === sort)!.label} onPress={() => setSorting(true)} />
                    <IconButton
                      icon={asList ? "grid" : "list"}
                      label={asList ? "Show as pictures" : "Show as a list"}
                      size={44}
                      onPress={() => setLayout(asList ? "grid" : "list")}
                    />
                  </View>
                </View>
                {asList ? (
                  <Card flush>
                    <Divided inset={78}>
                      {items.map((asset) => (
                        <Row
                          key={asset.id}
                          tile={
                            <MediaImage
                              uri={mediaFileUrl(asset.id)}
                              label={asset.name}
                              isVideo={asset.resource_type === "video"}
                              style={{ width: 52, height: 44, borderRadius: radii.compact }}
                            />
                          }
                          title={asset.name}
                          detail={[
                            asset.starred ? "Starred" : null,
                            asset.campaigns.length ? `Used in ${asset.campaigns.length}` : "Not used yet",
                            formatRelativeTime(asset.created_at),
                          ]
                            .filter(Boolean)
                            .join(" · ")}
                          onPress={() => setSelected(asset)}
                        />
                      ))}
                    </Divided>
                  </Card>
                ) : (
                  <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 12 }}>
                    {items.map((asset) => (
                      <Pressable
                        key={asset.id}
                        onPress={() => setSelected(asset)}
                        accessibilityRole="button"
                        accessibilityLabel={`${asset.name}${asset.starred ? ", starred" : ""}${asset.campaigns.length ? `, used in ${asset.campaigns.length}` : ""}`}
                        style={({ pressed }) => ({ width: "48%", gap: 6, opacity: pressed ? 0.8 : 1 })}
                      >
                        <MediaImage
                          uri={mediaFileUrl(asset.id)}
                          label={asset.name}
                          isVideo={asset.resource_type === "video"}
                          style={{ width: "100%", height: 112, borderRadius: radii.card }}
                        />
                        <View style={{ flexDirection: "row", gap: 6, alignItems: "center" }}>
                          <Text style={{ ...type.label, flex: 1 }} numberOfLines={1}>
                            {asset.name}
                          </Text>
                          {asset.starred ? <Icon name="star" size={14} color={ui.moneyText} /> : null}
                        </View>
                        <Text style={{ ...type.meta, color: ui.muted }} numberOfLines={1}>
                          {asset.campaigns.length ? `Used in ${asset.campaigns.length}` : "Not used yet"}
                        </Text>
                      </Pressable>
                    ))}
                  </View>
                )}
              </>
            ) : query.isError ? null : (
              <Card>
                <EmptyState
                  icon="image"
                  title={q || filter !== "all" ? "Nothing matches" : folderId ? "This folder is empty" : "No files yet"}
                  detail={
                    q || filter !== "all"
                      ? "Try another name or filter."
                      : canWrite
                        ? "Add artwork here to use it in any campaign."
                        : "Artwork your team uploads is kept here."
                  }
                  action={canWrite && !q && filter === "all" ? { label: "Upload files", onPress: () => void addFiles() } : undefined}
                />
              </Card>
            )}
            {query.data && query.data.totalPages > 1 ? (
              <View style={{ flexDirection: "row", alignItems: "center", gap: 10 }}>
                <Button kind="secondary" size="medium" label="Previous" disabled={page <= 1} onPress={() => setPage(page - 1)} style={{ flex: 1 }} />
                <Text style={{ ...type.meta, color: ui.muted }}>
                  {query.data.page} of {query.data.totalPages}
                </Text>
                <Button
                  kind="secondary"
                  size="medium"
                  label="Next"
                  disabled={page >= query.data.totalPages}
                  onPress={() => setPage(page + 1)}
                  style={{ flex: 1 }}
                />
              </View>
            ) : null}
          </>
        )}
      </Screen>

      <Sheet visible={adding && canWrite} onClose={() => setAdding(false)} title="Add to your library">
        <Card flush>
          <Divided inset={66}>
            <Row icon="upload" title="Upload files" detail={folder ? `Into ${folder.name}` : "From this phone"} onPress={() => {
                setAdding(false)
                // The phone's own picker can't open while the sheet is still closing.
                setTimeout(() => void addFiles(), 350)
              }}
            />
            <Row
              icon="folder-plus"
              title="New folder"
              onPress={() => {
                setAdding(false)
                setNaming({
                  title: "New folder",
                  label: "Folder name",
                  initial: "",
                  max: MEDIA_FOLDER_NAME_MAX,
                  save: (name) => createFolder.mutateAsync(name),
                })
              }}
            />
          </Divided>
        </Card>
      </Sheet>
      <Sheet visible={sorting} onClose={() => setSorting(false)} title="Order">
        <Card flush>
          <Divided>
            {SORTS.map((s) => (
              <Row
                key={s.value}
                title={s.label}
                trailing={s.value === sort ? <Icon name="check" /> : <View />}
                onPress={() => {
                  reset(() => setSort(s.value))
                  setSorting(false)
                }}
              />
            ))}
          </Divided>
        </Card>
      </Sheet>
      {selected ? (
        <AssetSheet
          asset={selected}
          folders={folders.data ?? []}
          canWrite={canWrite}
          onClose={() => setSelected(null)}
          onRename={() => {
            const asset = selected
            setSelected(null)
            setNaming({
              title: "Rename file",
              label: "File name",
              initial: asset.name,
              max: MEDIA_ASSET_NAME_MAX,
              save: (name) => rename.mutateAsync({ id: asset.id, name }),
            })
          }}
        />
      ) : null}
      {naming ? <NameSheet naming={naming} onClose={() => setNaming(null)} /> : null}
    </>
  )
}
