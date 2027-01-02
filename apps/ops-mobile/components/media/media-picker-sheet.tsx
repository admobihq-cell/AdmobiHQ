import { Button, Card, EmptyState, LoadError, Notice, Pill, Sheet, Text, radii, type as typeScale, useUi } from "@workspace/mobile-ui"
import type { OpsMediaAssetDto } from "@workspace/ops-contracts"
import { useEffect, useRef, useState } from "react"
import { Alert, View } from "react-native"

import { SkeletonMediaChoices } from "@/components/app/skeleton"
import { MediaThumb } from "@/components/media/media-thumb"
import { SearchBox } from "@/components/ui/search-box"
import { formatOpsError } from "@/lib/format-error"
import { API_URL } from "@/lib/ops-client"
import { pickArtwork } from "@/lib/pick-artwork"
import { useOpsMedia, useUploadOpsMedia } from "@/lib/use-ops-media"
import { useSearch } from "@/lib/use-search"

/** Chooses one file from the Media Manager, or uploads one to it first. What may be chosen is up to `check`. */
export function MediaPickerSheet({
  title,
  check,
  pictures = false,
  pendingId,
  problem,
  onPick,
  onClose,
  children,
}: {
  title: string
  /** `message` says why a file can't be used, or what to watch for. */
  check: (asset: OpsMediaAssetDto) => { level: "ok" | "warn" | "fail"; message: string | null }
  /** Offer only pictures for an upload. */
  pictures?: boolean
  pendingId: number | null
  /** What went wrong with the last choice. */
  problem: string | null
  onPick: (asset: OpsMediaAssetDto) => void
  onClose: () => void
  /** Shown instead of the files, for a step after the choice. */
  children?: React.ReactNode
}) {
  const ui = useUi()
  const search = useSearch()
  const [page, setPage] = useState({ search: "", number: 1 })
  // Other words start again at the first page.
  const number = page.search === search.query ? page.number : 1
  const query = useOpsMedia({ page: number, search: search.query, filter: "all", sort: "newest", folderId: null })
  const upload = useUploadOpsMedia()
  const [uploadProblem, setUploadProblem] = useState<string | null>(null)
  const busy = upload.isPending || pendingId !== null
  const items = query.data?.items ?? []
  const pages = query.data?.totalPages ?? 1
  const shown = useRef(true)
  useEffect(() => {
    shown.current = true
    return () => void (shown.current = false)
  }, [])

  async function add() {
    setUploadProblem(null)
    try {
      const [file] = await pickArtwork({ pictures })
      if (!file) return
      await upload.mutateAsync({ file, folderId: null })
      search.setText("")
      setPage({ search: "", number: 1 })
    } catch (error) {
      const message = formatOpsError(error, API_URL)
      if (shown.current) setUploadProblem(message)
      else Alert.alert("The upload didn't finish", message)
    }
  }

  return (
    <Sheet visible onClose={() => pendingId === null && onClose()} title={title}>
      {children ?? (
        <View style={{ gap: 12 }}>
          <SearchBox value={search.text} onChange={search.setText} placeholder="Search files">
            <Button size="medium" icon="upload" label="Upload" loading={upload.isPending} disabled={busy} onPress={() => void add()} />
          </SearchBox>
          {upload.isPending ? <Text style={{ ...typeScale.meta, color: ui.muted }}>You can close this. The upload goes on while the app is open, and the file goes to the Media Manager.</Text> : null}
          {(problem ?? uploadProblem) ? <Notice title={(problem ?? uploadProblem)!} /> : null}
          {query.isError ? <LoadError message={formatOpsError(query.error, API_URL)} onRetry={() => void query.refetch()} saved={Boolean(query.data)} /> : null}
          {query.isPending ? (
            <SkeletonMediaChoices />
          ) : items.length === 0 && !query.isError ? (
            <EmptyState
              icon={search.query ? "search" : "image"}
              title={search.query ? "No matches" : "No files yet"}
              detail={search.query ? "Try other words." : "Upload one. It is kept in the Media Manager to use again."}
            />
          ) : (
            items.map((asset) => {
              const { level, message } = check(asset)
              return (
                <Card key={asset.id}>
                  <View style={{ flexDirection: "row", gap: 12, alignItems: "center" }}>
                    <MediaThumb asset={asset} style={{ width: 96, height: 56, borderRadius: radii.tile }} />
                    <View style={{ flex: 1, gap: 4 }}>
                      <Text style={typeScale.row} numberOfLines={2}>
                        {asset.name}
                      </Text>
                      <Text style={{ ...typeScale.meta, color: ui.muted }}>{asset.width && asset.height ? `${asset.width} × ${asset.height}` : "Size unknown"}</Text>
                      {level === "ok" ? null : <Pill tone={level === "warn" ? "review" : "bad"} label={level === "warn" ? "May look soft" : "Can't be used"} />}
                    </View>
                  </View>
                  {message ? <Text style={{ ...typeScale.meta, color: ui.muted }}>{message}</Text> : null}
                  {level === "fail" ? null : (
                    <Button
                      kind="secondary"
                      size="medium"
                      label="Use this file"
                      accessibilityLabel={`Use ${asset.name}`}
                      loading={pendingId === asset.id}
                      disabled={busy}
                      onPress={() => onPick(asset)}
                    />
                  )}
                </Card>
              )
            })
          )}
          {pages > 1 ? <MediaPager page={number} pages={pages} onPage={(next) => setPage({ search: search.query, number: next })} /> : null}
        </View>
      )}
    </Sheet>
  )
}

export function MediaPager({ page, pages, onPage }: { page: number; pages: number; onPage: (page: number) => void }) {
  const ui = useUi()
  return (
    <View style={{ flexDirection: "row", alignItems: "center", gap: 10 }}>
      <Button kind="secondary" size="medium" label="Previous" disabled={page <= 1} onPress={() => onPage(page - 1)} style={{ flex: 1 }} />
      <Text style={{ ...typeScale.meta, color: ui.muted }}>
        {page} of {pages}
      </Text>
      <Button kind="secondary" size="medium" label="Next" disabled={page >= pages} onPress={() => onPage(page + 1)} style={{ flex: 1 }} />
    </View>
  )
}
