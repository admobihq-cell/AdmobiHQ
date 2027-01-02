"use client"

import { useRef, useState } from "react"
import { Upload } from "lucide-react"

import { MAX_CREATIVE_BYTES, type OpsMediaAssetDto } from "@workspace/ops-contracts"
import { Button } from "@workspace/ui/components/button"
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@workspace/ui/components/dialog"
import type { MediaCheck } from "@workspace/ui/components/media/media-grid"

import { useUploadOpsMedia } from "@/lib/use-ops-media"

import { OpsMediaGrid } from "./ops-media-grid"

/** Chooses one file from the Media Manager, or uploads one to it first. What may be chosen is up to `check` and `accept`. */
export function OpsMediaPicker({
  title,
  description,
  accept,
  check,
  onPick,
  onClose,
  notice,
  children,
}: {
  title: string
  description: string
  /** File endings offered for an upload, such as ".png". */
  accept: readonly string[]
  check: (asset: OpsMediaAssetDto) => MediaCheck
  /** Report your own errors: the picker stays open until you close it. */
  onPick: (asset: OpsMediaAssetDto) => Promise<unknown> | void
  onClose: () => void
  /** What went wrong with the last choice. */
  notice?: React.ReactNode
  /** Shown instead of the files, for a step after the choice. */
  children?: React.ReactNode
}) {
  const input = useRef<HTMLInputElement>(null)
  const upload = useUploadOpsMedia()
  const [folderId, setFolderId] = useState<number | null>(null)
  const [pendingId, setPendingId] = useState<number | null>(null)
  const [error, setError] = useState<string | null>(null)

  return (
    <Dialog open onOpenChange={(open) => !open && pendingId === null && onClose()}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-3xl">
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>{description}</DialogDescription>
        </DialogHeader>
        {children}
        {/* Hidden, not gone: going back finds the same folder and search. */}
        <div className={children ? "hidden" : "flex flex-col gap-4"}>
          <input
            ref={input}
            type="file"
            className="sr-only"
            tabIndex={-1}
            aria-label="File to upload"
            accept={accept.join(",")}
            onChange={(e) => {
              const file = e.target.files?.[0]
              e.target.value = ""
              if (!file) return
              const tooBig = file.size > MAX_CREATIVE_BYTES
              setError(tooBig ? `${file.name} is over ${Math.floor(MAX_CREATIVE_BYTES / 1024 / 1024)}MB.` : null)
              if (!tooBig) upload.mutate({ file, folderId })
            }}
          />
          <Button type="button" variant="outline" size="sm" className="self-start" loading={upload.isPending} loadingText="Uploading…" disabled={pendingId !== null} onClick={() => input.current?.click()}>
            <Upload data-icon="inline-start" />
            Upload
          </Button>
          {upload.isPending ? <p className="text-sm text-muted-foreground">You can close this. The upload goes on while you stay on this site, and the file goes to the Media Manager.</p> : null}
          {error ? (
            <p role="alert" className="text-sm text-destructive">
              {error}
            </p>
          ) : null}
          {notice}
          <OpsMediaGrid
            folderId={folderId}
            onFolderChange={setFolderId}
            selection={{
              check,
              addedIds: [],
              pendingId,
              onSelect: (asset) => {
                setPendingId(asset.id)
                void Promise.resolve(onPick(asset)).finally(() => setPendingId(null))
              },
            }}
          />
        </div>
      </DialogContent>
    </Dialog>
  )
}
