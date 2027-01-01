"use client"

import { useRef, useState, type ReactNode } from "react"
import { useAuth } from "@clerk/nextjs"
import { ArrowLeft, FolderOpen, Upload } from "lucide-react"
import { toast } from "sonner"
import {
  CREATIVE_FORMATS_LABEL,
  MAX_CREATIVE_BYTES,
  specsForFormat,
  type CampaignCreativeDto,
  type CampaignDto,
  type CampaignFormat,
  type MediaAssetDto,
} from "@workspace/ops-contracts"
import {
  canReplaceArtwork,
  customerArtworkState,
  newArtworkProblem,
  panelToReplace,
  replaceArtworkNotes,
  replaceClosed,
  videoLimitNote,
  withdrawClosed,
  type ArtworkState,
} from "@workspace/ops-contracts/campaign-change-format"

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
import { useBlockedReason } from "@workspace/ui/components/account-restriction"
import { Button } from "@workspace/ui/components/button"
import { Card, CardContent } from "@workspace/ui/components/card"
import { StatusPill } from "@workspace/ui/components/dashboard/status-pill"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@workspace/ui/components/dialog"
import { useConfirmStep } from "@workspace/ui/hooks/use-confirm-step"
import { cn } from "@workspace/ui/lib/utils"
import { ACCEPT, CreativeUploadField, readDimensions } from "@/components/campaigns/creative-upload-field"
import { BlobPreview } from "@/components/media/blob-preview"
import { MediaGrid } from "@/components/media/media-grid"
import { fetchMediaBlob } from "@/lib/media-client"
import { useArtworkChange } from "@/lib/use-campaign-changes"
import { useOrgPermissions } from "@/lib/use-org"

type ArtworkChange = ReturnType<typeof useArtworkChange>

/**
 * The artwork of a campaign that can't be edited any more. With the `artwork_changes` flag on, an approved campaign's
 * files can be replaced: ops checks the new one and loads it, and until then the old one stays on.
 */
export function ApprovedArtwork({ campaign, replaceOn }: { campaign: CampaignDto; replaceOn: boolean }) {
  const { can } = useOrgPermissions()
  const canWrite = can("creatives:write")
  const blocked = useBlockedReason() !== null
  const change = useArtworkChange(campaign.id)
  const [replacing, setReplacing] = useState<CampaignCreativeDto | null>(null)

  // Why something closed by itself, or that it worked: the card it was about can be gone by then.
  const [note, setNote] = useState<string | null>(null)
  const [withdrawing, setWithdrawing] = useState<{ id: number; name: string } | null>(null)
  const state = customerArtworkState(campaign)

  const replaceable = canReplaceArtwork(campaign)
  // It arrived after all, or a teammate sent one first.
  if (replacing && !replaceable && !change.busy) {
    setReplacing(null)
    if (!change.problem) setNote(replaceClosed(campaign))
  }
  // The question is about one change, so it never comes back for the next one.
  if (withdrawing && !(state?.open && state.change.id === withdrawing.id)) {
    setWithdrawing(null)
    setNote(withdrawClosed(withdrawing.name))
  }
  // The same button stays, switched off, while a change is open.
  const offered = replaceOn && canWrite && (replaceable || state?.open)

  return (
    <div className="space-y-3">
      {state ? (
        <ArtworkChangeCard
          state={state}
          canWrite={canWrite}
          change={change}
          asking={withdrawing !== null}
          onAsk={(asking) => {
            setNote(null)
            setWithdrawing(asking ? { id: state.change.id, name: state.change.new_name } : null)
          }}
          onWithdrawn={() => setNote(`"${state.change.new_name}" is withdrawn.`)}
        />
      ) : null}
      {note ? (
        <p role="status" className="rounded-lg border bg-muted/50 px-3 py-2.5 text-sm wrap-anywhere">
          {note}
        </p>
      ) : null}
      {change.sending && !replacing ? (
        <p role="status" className="rounded-lg border bg-muted/50 px-3 py-2.5 text-sm">
          Sending your new artwork. Keep this page open until it finishes.
        </p>
      ) : null}
      {replacing ? null : <Problem change={change} />}
      {campaign.creatives.length === 0 ? (
        <p className="text-sm text-muted-foreground">No creative uploaded.</p>
      ) : (
        <CreativeUploadField
          campaignId={campaign.id}
          format={campaign.format as CampaignFormat}
          creatives={campaign.creatives}
          disabled
          replace={
            offered
              ? {
                  disabled: !replaceable || change.busy || blocked,
                  onReplace: (creative) => {
                    change.clear()
                    setNote(null)
                    setReplacing(creative)
                  },
                }
              : undefined
          }
        />
      )}
      <ReplaceDialog campaign={campaign} old={replacing} change={change} onClose={() => setReplacing(null)} />
    </div>
  )
}

function Problem({ change }: { change: ArtworkChange }) {
  if (!change.problem) return null
  return (
    <div role="alert" className="flex flex-wrap items-center justify-between gap-2 rounded-lg border bg-muted/50 px-3 py-2.5 text-sm">
      <p className="min-w-0 flex-1 basis-48 wrap-anywhere">{change.problem}</p>
      {change.checkAgain ? (
        <Button type="button" size="sm" variant="outline" onClick={change.checkAgain}>
          Check again
        </Button>
      ) : null}
    </div>
  )
}

/** New artwork we closed when a campaign came back for changes, with the reason. Goes above its artwork. */
export function ClosedArtwork({ campaign }: { campaign: CampaignDto }) {
  const state = customerArtworkState(campaign)
  return state ? <ArtworkStateCard state={state} /> : null
}

/** Where the latest change stands: waiting, approved, loaded or rejected, in our team's words. */
function ArtworkStateCard({ state, children }: { state: ArtworkState; children?: ReactNode }) {
  const { getToken } = useAuth()
  const { can } = useOrgPermissions()
  const file = state.change.new_file

  return (
    <Card className="shadow-none">
      <CardContent className="flex flex-col gap-4 p-4 sm:flex-row sm:items-start">
        {file && can("media:read") ? (
          <div className="w-full shrink-0 overflow-hidden rounded-lg border bg-muted/20 sm:w-52">
            <BlobPreview
              queryKey={["media-asset-blob", file.media_asset_id]}
              load={() => fetchMediaBlob(getToken, file.media_asset_id)}
              isVideo={file.resource_type === "video"}
              lazy={file.resource_type === "video"}
              alt={state.change.new_name}
              className="h-24"
            />
          </div>
        ) : null}
        <div className="min-w-0 flex-1 space-y-2">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="text-sm font-semibold">New artwork</h3>
            <StatusPill tone={state.tone}>{state.label}</StatusPill>
          </div>
          <p className="text-sm text-muted-foreground wrap-anywhere">{state.detail}</p>
          {state.reason ? <p className="text-sm whitespace-pre-line wrap-anywhere">{state.reason}</p> : null}
          {children}
        </div>
      </CardContent>
    </Card>
  )
}

function ArtworkChangeCard({
  state,
  canWrite,
  change,
  asking,
  onAsk,
  onWithdrawn,
}: {
  state: ArtworkState
  canWrite: boolean
  change: ArtworkChange
  asking: boolean
  onAsk: (asking: boolean) => void
  onWithdrawn: () => void
}) {
  const step = useConfirmStep()
  return (
    <ArtworkStateCard state={state}>
      {state.open && canWrite ? (
        <Button
          type="button"
          size="sm"
          variant="outline"
          disabled={change.busy}
          loading={change.withdrawing}
          loadingText="Withdrawing…"
          onClick={() => {
            change.clear()
            onAsk(true)
          }}
        >
          Withdraw new artwork
        </Button>
      ) : null}

      <AlertDialog open={asking && state.open} onOpenChange={onAsk}>
        <AlertDialogContent {...step.contentProps}>
          <AlertDialogHeader>
            <AlertDialogTitle>Withdraw the new artwork?</AlertDialogTitle>
            <AlertDialogDescription className="wrap-anywhere">
              &quot;{state.change.new_name}&quot; won&apos;t go on the screens, and &quot;{state.change.old_name}&quot; stays on this
              campaign. The file stays in your Media Manager.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Keep it</AlertDialogCancel>
            <AlertDialogAction
              variant="destructive"
              onClick={(event) => {
                if (step.tooSoon()) return event.preventDefault()
                change.withdraw(state.change.id, onWithdrawn)
              }}
            >
              Withdraw
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </ArtworkStateCard>
  )
}

function ReplaceDialog({
  campaign,
  old,
  change,
  onClose,
}: {
  campaign: CampaignDto
  old: CampaignCreativeDto | null
  change: ArtworkChange
  onClose: () => void
}) {
  const step = useConfirmStep()
  const [library, setLibrary] = useState(false)
  const close = () => {
    setLibrary(false)
    onClose()
  }
  return (
    <Dialog open={old !== null} onOpenChange={(open) => !open && close()}>
      <DialogContent {...step.contentProps} className={cn("max-h-[85vh] overflow-y-auto", library ? "sm:max-w-3xl" : "sm:max-w-lg")}>
        {old ? <ReplaceBody key={old.id} campaign={campaign} old={old} change={change} step={step} library={library} setLibrary={setLibrary} onClose={close} /> : null}
      </DialogContent>
    </Dialog>
  )
}

function ReplaceBody({
  campaign,
  old,
  change,
  step,
  library,
  setLibrary,
  onClose,
}: {
  campaign: CampaignDto
  old: CampaignCreativeDto
  change: ArtworkChange
  step: ReturnType<typeof useConfirmStep>
  library: boolean
  setLibrary: (open: boolean) => void
  onClose: () => void
}) {
  const { getToken } = useAuth()
  const { can } = useOrgPermissions()
  const inputRef = useRef<HTMLInputElement>(null)
  const [picked, setPicked] = useState<File | MediaAssetDto | null>(null)
  const [problem, setProblem] = useState<string | null>(null)

  const format = panelToReplace(campaign, old)
  const limits = [
    specsForFormat(format).map((spec) => `${spec.label}, ${spec.aspectLabel}`).join(" or "),
    videoLimitNote(campaign, old),
    CREATIVE_FORMATS_LABEL,
    `Up to ${Math.floor(MAX_CREATIVE_BYTES / 1024 / 1024)}MB`,
  ]

  /** The same checks the API makes, before a long upload rather than after it. */
  async function pickFile(file: File | undefined) {
    if (inputRef.current) inputRef.current.value = ""
    if (!file) return
    change.clear()
    if (file.size > MAX_CREATIVE_BYTES) return setProblem(`${file.name} is over ${Math.floor(MAX_CREATIVE_BYTES / 1024 / 1024)}MB.`)
    const size = await readDimensions(file)
    const refusal = size && newArtworkProblem(campaign, old, size)
    setProblem(refusal)
    if (refusal) return
    step.arm()
    setPicked(file)
  }

  function pickAsset(asset: MediaAssetDto) {
    change.clear()
    const refusal = newArtworkProblem(campaign, old, {
      width: asset.width,
      height: asset.height,
      durationSeconds: asset.duration_seconds == null ? null : Number(asset.duration_seconds),
    })
    setProblem(refusal)
    // "Use this file" gives way to this step, so a second click could land on Send.
    step.arm()
    if (!refusal) setPicked(asset)
    setLibrary(false)
  }

  if (library) {
    return (
      <>
        <DialogHeader>
          <DialogTitle>Media Manager</DialogTitle>
          <DialogDescription className="wrap-anywhere">Pick a file to replace &quot;{old.name}&quot;.</DialogDescription>
        </DialogHeader>
        <Button type="button" variant="ghost" size="sm" className="w-fit" onClick={() => setLibrary(false)}>
          <ArrowLeft data-icon="inline-start" />
          Back
        </Button>
        <MediaGrid
          selection={{
            format,
            attachedAssetIds: campaign.creatives.map((creative) => creative.media_asset_id),
            pendingAssetId: null,
            onSelect: pickAsset,
          }}
        />
      </>
    )
  }

  const isFile = picked instanceof File
  return (
    <>
      <DialogHeader>
        <DialogTitle>Replace artwork</DialogTitle>
        <DialogDescription className="wrap-anywhere">New artwork in place of &quot;{old.name}&quot;.</DialogDescription>
      </DialogHeader>

      <div className="grid gap-2 rounded-lg border bg-muted/50 px-3 py-2.5 text-sm">
        {replaceArtworkNotes(campaign, old.name).map((note) => (
          <p key={note} className="wrap-anywhere">
            {note}
          </p>
        ))}
      </div>

      {picked ? (
        <div className="min-w-0 overflow-hidden rounded-lg border bg-muted/20">
          <BlobPreview
            key={picked.name}
            queryKey={isFile ? ["picked-artwork", picked.name, picked.size, picked.lastModified] : ["media-asset-blob", picked.id]}
            load={async () => (isFile ? picked : fetchMediaBlob(getToken, picked.id))}
            isVideo={isFile ? picked.type.startsWith("video/") : picked.resource_type === "video"}
            lazy={!isFile && picked.resource_type === "video"}
            alt={picked.name}
          />
          <p className="truncate border-t px-3 py-2 text-xs text-muted-foreground" title={picked.name}>
            {picked.name}
          </p>
        </div>
      ) : null}

      <input ref={inputRef} type="file" accept={ACCEPT} className="sr-only" tabIndex={-1} aria-label="New artwork file" onChange={(event) => void pickFile(event.target.files?.[0])} />
      <div className="flex flex-col gap-2 sm:flex-row">
        <Button type="button" variant="outline" className="sm:flex-1" disabled={change.busy} onClick={() => inputRef.current?.click()}>
          <Upload data-icon="inline-start" />
          {picked ? "Upload another file" : "Upload a file"}
        </Button>
        {can("media:read") ? (
          <Button type="button" variant="outline" className="sm:flex-1" disabled={change.busy} onClick={() => setLibrary(true)}>
            <FolderOpen data-icon="inline-start" />
            Browse Media Manager
          </Button>
        ) : null}
      </div>
      <p className="text-xs text-muted-foreground">{limits.filter(Boolean).join(" · ")}</p>

      {problem ? (
        <p role="alert" className="text-sm text-destructive wrap-anywhere">
          {problem}
        </p>
      ) : null}
      <Problem change={change} />

      <DialogFooter>
        <Button type="button" variant="outline" onClick={onClose}>
          {change.sending ? "Close" : "Cancel"}
        </Button>
        <Button
          type="button"
          disabled={!picked || change.busy}
          loading={change.sending}
          loadingText="Sending…"
          onClick={() => {
            if (!picked || step.tooSoon()) return
            change.send({ creativeId: old.id, ...(isFile ? { file: picked } : { mediaAssetId: picked.id }) }, () => {
              toast.success("New artwork sent for review")
              onClose()
            })
          }}
        >
          Send for review
        </Button>
      </DialogFooter>
    </>
  )
}
