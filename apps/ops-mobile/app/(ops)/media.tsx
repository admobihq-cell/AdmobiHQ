import { Button, Card, Divided, EmptyState, Icon, LoadError, Notice, Row, Screen, Sheet, Text, radii, type as typeScale, useUi } from "@workspace/mobile-ui"
import { MEDIA_ASSET_NAME_MAX, MEDIA_FOLDER_NAME_MAX, deleteMediaNote, formatBytes, formatRelativeTime, type MediaFolderDto, type OpsMediaAssetDto } from "@workspace/ops-contracts"
import type { MediaFilter, MediaSort } from "@workspace/ops-contracts/customer-paths"
import { useLocalSearchParams, useRouter } from "expo-router"
import { useState } from "react"
import { Pressable, View } from "react-native"

import { DescriptionField } from "@/components/announcements/picture-field"
import { FilterMenus } from "@/components/app/filter-menus"
import { PhotoViewer, type OpenPhoto } from "@/components/app/private-image"
import { SkeletonMediaGrid } from "@/components/app/skeleton"
import { MediaPager } from "@/components/media/media-picker-sheet"
import { MediaThumb } from "@/components/media/media-thumb"
import { Field, Label } from "@/components/ui"
import { SearchBox } from "@/components/ui/search-box"
import { formatOpsError } from "@/lib/format-error"
import { API_URL, useOpsClient } from "@/lib/ops-client"
import { usePageHeader } from "@/lib/page-header"
import { pickArtwork } from "@/lib/pick-artwork"
import {
  useCreateOpsMediaFolder,
  useDeleteOpsMedia,
  useDeleteOpsMediaFolder,
  useOpsMedia,
  useOpsMediaFolders,
  useRenameOpsMediaFolder,
  useStarOpsMedia,
  useUpdateOpsMedia,
  useUploadOpsMedia,
} from "@/lib/use-ops-media"
import { useSearch } from "@/lib/use-search"

const FILTERS: { key: MediaFilter; label: string }[] = [
  { key: "starred", label: "Starred" },
  { key: "image", label: "Images" },
  { key: "video", label: "Videos" },
  { key: "used", label: "Used" },
  { key: "unused", label: "Unused" },
]
const SORTS: { value: MediaSort; label: string }[] = [
  { value: "newest", label: "Newest first" },
  { value: "name", label: "Name" },
  { value: "size", label: "File size" },
]
const files = (count: number) => `${count} ${count === 1 ? "file" : "files"}`
const wrong = (error: unknown) => formatOpsError(error, API_URL)

/**
 * The ops Media Manager: the same files, folders, stars and rules as the web's /media. A folder is this
 * screen again with `?folder=3`, so going back leaves the folder like any other screen.
 */
export default function MediaScreen() {
  const ui = useUi()
  const router = useRouter()
  const askedFolder = Number(useLocalSearchParams<{ folder?: string }>().folder) || null
  const search = useSearch()
  const [filter, setFilter] = useState<MediaFilter>("all")
  const [sort, setSort] = useState<MediaSort>("newest")
  const [page, setPage] = useState(1)
  const [asked, setAsked] = useState("")
  const [selected, setSelected] = useState<OpsMediaAssetDto | null>(null)
  const [sheet, setSheet] = useState<"sort" | "new-folder" | "folder" | null>(null)
  const [uploading, setUploading] = useState<string | null>(null)
  const [problem, setProblem] = useState<string | null>(null)

  const foldersQuery = useOpsMediaFolders()
  const folders = foldersQuery.data ?? []
  // Somebody deleted it: show all files instead. An old list may just not have a new folder yet.
  const listIsNew = foldersQuery.isFetchedAfterMount || !foldersQuery.isFetching
  const folderGone = askedFolder !== null && foldersQuery.data !== undefined && listIsNew && !folders.some((f) => f.id === askedFolder)
  const folderId = folderGone ? null : askedFolder
  const folder = folders.find((f) => f.id === folderId)
  const query = useOpsMedia({ page, search: search.query, filter, sort, folderId })
  const upload = useUploadOpsMedia()
  const createFolder = useCreateOpsMediaFolder()
  usePageHeader(folder?.name ?? (folderId ? "Folder" : "Media Manager"))

  if (asked !== search.query) {
    setAsked(search.query)
    setPage(1)
  }
  // Deleting or moving the last file on the last page leaves it empty: step back to one that isn't.
  const lastPage = Math.max(1, query.data?.totalPages ?? page)
  if (page > lastPage) setPage(lastPage)

  const filtering = filter !== "all" || search.query !== ""
  const items = query.data?.items ?? []
  const close = () => setSheet(null)
  const refresh = () => {
    void query.refetch()
    void foldersQuery.refetch()
  }

  async function addFiles() {
    setProblem(null)
    const failed: string[] = []
    try {
      const picked = await pickArtwork({ multiple: true })
      for (const [i, file] of picked.entries()) {
        setUploading(picked.length > 1 ? `Uploading ${i + 1} of ${picked.length}…` : "Uploading…")
        await upload.mutateAsync({ file, folderId }).catch((error) => failed.push(picked.length > 1 ? `${file.name}: ${wrong(error)}` : wrong(error)))
      }
    } catch (error) {
      failed.push(wrong(error))
    }
    setUploading(null)
    if (failed.length) setProblem(failed.join("\n"))
  }

  return (
    <>
      <Screen
        refreshing={query.isRefetching}
        onRefresh={refresh}
      >
        <SearchBox value={search.text} onChange={search.setText} placeholder="Search files">
          <Button sends size="medium" icon="upload" label="Upload" disabled={uploading !== null} onPress={() => void addFiles()} />
        </SearchBox>
        <FilterMenus
          menus={[
            {
              label: "Show",
              options: FILTERS.map(({ key, label }) => ({ value: key, label })),
              value: filter === "all" ? null : filter,
              onChange: (key) => {
                setFilter((key as MediaFilter | null) ?? "all")
                setPage(1)
              },
            },
          ]}
        />
        <View style={{ flexDirection: "row", gap: 8 }}>
          {folder ? (
            <Button kind="secondary" size="medium" icon="folder" label="Rename or delete folder" onPress={() => setSheet("folder")} />
          ) : folderId ? null : (
            <Button kind="secondary" size="medium" icon="folder-plus" label="New folder" onPress={() => setSheet("new-folder")} />
          )}
        </View>
        {uploading ? (
          <Text style={{ ...typeScale.label, color: ui.muted }} accessibilityLiveRegion="polite">
            {uploading}
          </Text>
        ) : null}
        {problem ? <Notice title={problem} onPress={() => setProblem(null)} /> : null}
        {folderGone ? <Notice title="That folder was deleted. Its files are still here, with all the others." /> : null}
        {foldersQuery.isLoadingError && !query.isError ? <LoadError message={`The folders didn't load. ${wrong(foldersQuery.error)}`} onRetry={() => void foldersQuery.refetch()} /> : null}

        {!folderId && !filtering && folders.length > 0 ? (
          <Card flush>
            <Divided inset={66}>
              {folders.map((f) => (
                <Row key={f.id} icon="folder" title={f.name} detail={files(f.file_count)} onPress={() => router.push(`/(ops)/media?folder=${f.id}` as never)} />
              ))}
            </Divided>
          </Card>
        ) : null}

        {query.isError ? <LoadError message={wrong(query.error)} onRetry={refresh} saved={Boolean(query.data)} /> : null}
        {query.isPending ? (
          <SkeletonMediaGrid />
        ) : items.length > 0 ? (
          <>
            <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center" }}>
              <Text style={{ ...typeScale.label, color: ui.muted }}>{files(query.data!.total)}</Text>
              <Button kind="text" size="medium" label={SORTS.find((s) => s.value === sort)!.label} accessibilityLabel="Change the order" onPress={() => setSheet("sort")} />
            </View>
            <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 12 }}>
              {items.map((asset) => (
                <Pressable
                  key={asset.id}
                  onPress={() => setSelected(asset)}
                  accessibilityRole="button"
                  accessibilityLabel={`${asset.name}${asset.starred ? ", starred" : ""}${asset.used_in.length ? `, used in ${asset.used_in.length}` : ""}`}
                  style={({ pressed }) => ({ width: "48%", gap: 6, opacity: pressed ? 0.8 : 1 })}
                >
                  <MediaThumb asset={asset} style={{ width: "100%", height: 112, borderRadius: radii.card }} />
                  <View style={{ flexDirection: "row", gap: 6, alignItems: "center" }}>
                    <Text style={{ ...typeScale.label, flex: 1 }} numberOfLines={1}>
                      {asset.name}
                    </Text>
                    {asset.starred ? <Icon name="star" size={14} color={ui.moneyText} /> : null}
                  </View>
                  <Text style={{ ...typeScale.meta, color: ui.muted }} numberOfLines={1}>
                    {asset.used_in.length ? `Used in ${asset.used_in.length}` : "Not used yet"}
                  </Text>
                </Pressable>
              ))}
            </View>
          </>
        ) : query.isError ? null : (
          <Card>
            <EmptyState
              icon={filtering ? "search" : "image"}
              title={filtering ? "Nothing matches" : folderId ? "This folder is empty" : "No files yet"}
              detail={filtering ? "Try another name or filter." : "Upload a file once and use it in messages and bookings."}
            />
          </Card>
        )}
        {lastPage > 1 ? <MediaPager page={page} pages={lastPage} onPage={setPage} /> : null}
      </Screen>

      <Sheet visible={sheet === "sort"} onClose={close} title="Order">
        <Card flush>
          <Divided>
            {SORTS.map((s) => (
              <Row
                key={s.value}
                title={s.label}
                trailing={s.value === sort ? <Icon name="check" /> : <View />}
                onPress={() => {
                  setSort(s.value)
                  setPage(1)
                  close()
                }}
              />
            ))}
          </Divided>
        </Card>
      </Sheet>
      {sheet === "new-folder" ? (
        <Sheet visible onClose={close} title="New folder">
          <NameForm label="Folder name" max={MEDIA_FOLDER_NAME_MAX} save={(name) => createFolder.mutateAsync(name)} onDone={close} />
        </Sheet>
      ) : null}
      {sheet === "folder" && folder ? (
        <FolderSheet
          folder={folder}
          onClose={close}
          onDeleted={() => {
            close()
            if (router.canGoBack()) router.back()
            else router.replace("/(ops)/media" as never)
          }}
        />
      ) : null}
      {selected ? <FileSheet asset={selected} folders={folders} onClose={() => setSelected(null)} /> : null}
    </>
  )
}

/** One name in a sheet, with its own Save button and its own error. */
function NameForm({ label, initial = "", max, save, onDone }: { label: string; initial?: string; max: number; save: (name: string) => Promise<unknown>; onDone: () => void }) {
  const [name, setName] = useState(initial)
  const [busy, setBusy] = useState(false)
  const [problem, setProblem] = useState<string | null>(null)
  const submit = () => {
    setBusy(true)
    setProblem(null)
    save(name.trim())
      .then(onDone, (error) => setProblem(wrong(error)))
      .finally(() => setBusy(false))
  }
  return (
    <View style={{ gap: 14 }}>
      <View>
        <Label>{label}</Label>
        <Field value={name} onChangeText={setName} accessibilityLabel={label} maxLength={max} autoCapitalize="sentences" editable={!busy} />
      </View>
      {problem ? <Notice title={problem} /> : null}
      <Button sends label="Save" loading={busy} disabled={busy || !name.trim() || name.trim() === initial} onPress={submit} />
    </View>
  )
}

/** Asked in the same sheet, not in a second one on top of it. */
function DeleteQuestion({ text, label, pending, error, onDelete, onBack }: { text: string; label: string; pending: boolean; error: unknown; onDelete: () => void; onBack: () => void }) {
  const ui = useUi()
  return (
    <View style={{ gap: 14 }}>
      <Text style={{ ...typeScale.body, color: ui.muted }}>{text}</Text>
      {error ? <Notice title={wrong(error)} /> : null}
      <Button sends kind="danger" label={label} loading={pending} disabled={pending} onPress={onDelete} />
      <Button kind="text" label="Back" disabled={pending} onPress={onBack} />
    </View>
  )
}

function FolderSheet({ folder, onClose, onDeleted }: { folder: MediaFolderDto; onClose: () => void; onDeleted: () => void }) {
  const [asking, setAsking] = useState(false)
  const rename = useRenameOpsMediaFolder()
  const remove = useDeleteOpsMediaFolder()
  return (
    <Sheet visible onClose={() => !remove.isPending && onClose()} title={asking ? `Delete ${folder.name}?` : "Folder"}>
      {asking ? (
        <DeleteQuestion
          text="It will be gone for everyone on the team. The files inside stay in the Media Manager."
          label="Delete folder"
          pending={remove.isPending}
          error={remove.error}
          onDelete={() => remove.mutate(folder.id, { onSuccess: onDeleted })}
          onBack={() => setAsking(false)}
        />
      ) : (
        <>
          <NameForm label="Folder name" initial={folder.name} max={MEDIA_FOLDER_NAME_MAX} save={(name) => rename.mutateAsync({ id: folder.id, name })} onDone={onClose} />
          <Button kind="text" label="Delete folder" onPress={() => setAsking(true)} />
        </>
      )}
    </Sheet>
  )
}

const USE_KIND: Record<string, string | undefined> = { greeting: "Coming greeting", announcement: "Sent message", booking: "Has its own copy" }

function FileSheet({ asset, folders, onClose }: { asset: OpsMediaAssetDto; folders: MediaFolderDto[]; onClose: () => void }) {
  const ui = useUi()
  const star = useStarOpsMedia()
  const update = useUpdateOpsMedia()
  const remove = useDeleteOpsMedia()
  const [step, setStep] = useState<"menu" | "rename" | "describe" | "move" | "delete">("menu")
  const [starred, setStarred] = useState(asset.starred)
  const [open, setOpen] = useState<OpenPhoto | null>(null)
  const client = useOpsClient()
  const [alt, setAlt] = useState(asset.alt ?? "")
  const back = <Button kind="text" label="Back" disabled={update.isPending} onPress={() => setStep("menu")} />
  const facts = [
    asset.width && asset.height ? `${asset.width} × ${asset.height}` : null,
    asset.duration_seconds ? `${Number(asset.duration_seconds).toFixed(1)}s` : null,
    formatBytes(asset.size_bytes),
  ]

  return (
    <Sheet
      visible
      onClose={() => !remove.isPending && !update.isPending && onClose()}
      title={{ menu: asset.name, rename: "Rename file", describe: "Description", move: "Move to folder", delete: `Delete ${asset.name}?` }[step]}
    >
      {step === "delete" ? (
        <DeleteQuestion text={deleteMediaNote(asset)} label="Delete" pending={remove.isPending} error={remove.error} onDelete={() => remove.mutate(asset.id, { onSuccess: onClose })} onBack={() => setStep("menu")} />
      ) : step === "rename" ? (
        <>
          <NameForm label="File name" initial={asset.name} max={MEDIA_ASSET_NAME_MAX} save={(name) => update.mutateAsync({ id: asset.id, name })} onDone={onClose} />
          {back}
        </>
      ) : step === "describe" ? (
        <View style={{ gap: 14 }}>
          <DescriptionField value={alt} onChange={setAlt} editable={!update.isPending} />
          <Text style={{ ...typeScale.meta, color: ui.muted }}>Messages already sent keep the description they went out with.</Text>
          {update.error ? <Notice title={wrong(update.error)} /> : null}
          <Button sends label="Save" loading={update.isPending} disabled={update.isPending || !alt.trim() || alt.trim() === asset.alt} onPress={() => update.mutate({ id: asset.id, alt: alt.trim() }, { onSuccess: onClose })} />
          {back}
        </View>
      ) : step === "move" ? (
        <>
          {update.error ? <Notice title={wrong(update.error)} /> : null}
          <Card flush>
            <Divided>
              {[{ id: null, name: "No folder" }, ...folders].map((f) => (
                <Row
                  key={f.id ?? "none"}
                  title={f.name}
                  trailing={asset.folder_id === f.id ? <Icon name="check" /> : <View />}
                  onPress={() => {
                    if (!update.isPending) update.mutate({ id: asset.id, folderId: f.id }, { onSuccess: onClose })
                  }}
                />
              ))}
            </Divided>
          </Card>
          {back}
        </>
      ) : (
        <>
          <Pressable
            onPress={() => setOpen({ uri: client.media.fileUrl(asset.id), label: asset.alt ?? asset.name, video: asset.resource_type === "video" })}
            accessibilityRole="button"
            accessibilityLabel={asset.resource_type === "video" ? `Play ${asset.name}` : `Open ${asset.name} full size`}
          >
            <MediaThumb asset={asset} style={{ width: "100%", height: 180, borderRadius: radii.card }} />
          </Pressable>
          <PhotoViewer photo={open} onClose={() => setOpen(null)} />
          <View style={{ gap: 2 }}>
            <Text style={typeScale.label}>{facts.filter(Boolean).join(" · ")}</Text>
            <Text style={{ ...typeScale.meta, color: ui.muted }}>
              Uploaded {formatRelativeTime(asset.created_at).replace(/^(Just now|Yesterday)$/, (w) => w.toLowerCase())}
              {asset.created_by_name ? ` by ${asset.created_by_name}` : ""}
            </Text>
          </View>
          {star.error ? <Notice title={wrong(star.error)} /> : null}
          <Card flush>
            <Divided inset={66}>
              <Row
                icon="star"
                title={starred ? "Remove star" : "Add star"}
                trailing={<View />}
                onPress={() => {
                  if (star.isPending) return
                  setStarred(!starred)
                  star.mutate({ id: asset.id, starred: !starred }, { onError: () => setStarred(starred) })
                }}
              />
              <Row icon="edit-2" title="Rename" onPress={() => setStep("rename")} />
              <Row icon="file-text" title="Description" detail={asset.alt ?? "None yet"} onPress={() => setStep("describe")} />
              {folders.length > 0 ? <Row icon="folder" title="Move to folder" onPress={() => setStep("move")} /> : null}
              <Row icon="trash-2" title="Delete" onPress={() => setStep("delete")} />
            </Divided>
          </Card>
          {asset.used_in.length > 0 ? (
            <Card flush>
              <Divided>
                {asset.used_in.map((use, i) => (
                  <Row key={i} title={use.label} detail={USE_KIND[use.kind]} />
                ))}
              </Divided>
            </Card>
          ) : null}
        </>
      )}
    </Sheet>
  )
}
