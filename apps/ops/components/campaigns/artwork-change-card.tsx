"use client"

import { useEffect, useRef, useState } from "react"
import { useMutation, useQueryClient } from "@tanstack/react-query"
import { toast } from "sonner"
import type { CreativeChangeReviewInput, OpsCampaignDto } from "@workspace/ops-contracts"
import {
  LOADED_QUESTION,
  SECOND_PRESS_MS,
  artworkMoved,
  opsArtworkProblem,
  opsArtworkState,
  outcomeUnknown,
  readUntilSeen,
  type ArtworkOnScreen,
  type SendCheck,
} from "@workspace/ops-contracts/campaign-change-format"
import { ORG_SUSPENDED_APPROVE_ARTWORK } from "@workspace/ops-contracts/account-control-ui"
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
import { Button } from "@workspace/ui/components/button"
import { StatusPill } from "@workspace/ui/components/dashboard/status-pill"
import { Textarea } from "@workspace/ui/components/textarea"
import { useConfirmStep } from "@workspace/ui/hooks/use-confirm-step"
import { FilePreview } from "@/components/campaigns/file-preview"
import { SectionCard } from "@/components/ui/section-card"
import { formatDateTime } from "@/lib/format"
import { useOpsClient } from "@/lib/ops-client"

const DONE: Record<CreativeChangeReviewInput["action"], string> = {
  approve: "New artwork approved",
  reject: "New artwork rejected",
  loaded: "New artwork marked as loaded",
}

/** The latest new artwork on an approved campaign: check it, then say when it's playing. Nothing when there is none. */
export function ArtworkChangeCard({ campaign }: { campaign: OpsCampaignDto }) {
  const client = useOpsClient()
  const queryClient = useQueryClient()
  const step = useConfirmStep()
  const [rejecting, setRejecting] = useState(false)
  const [reason, setReason] = useState("")
  const [loading, setLoading] = useState(false)
  const [check, setCheck] = useState<SendCheck>("checking")
  const state = opsArtworkState(campaign)
  const changeId = state?.change.id

  const detailKey = ["ops-campaigns", "detail", campaign.id]
  async function readAgain(lost: boolean) {
    setCheck("checking")
    try {
      const answered = (c: OpsCampaignDto) => {
        const now = opsArtworkState(c)
        return now?.change.id !== changeId || now?.step !== state?.step
      }
      queryClient.setQueryData(detailKey, await readUntilSeen(() => client.campaigns.get(campaign.id), (c) => !lost || answered(c)))
      setCheck("checked")
    } catch {
      setCheck("unchecked")
    }
  }

  const mutationKey = ["artwork-review", campaign.id]
  const review = useMutation({
    mutationKey,
    networkMode: "always",
    mutationFn: (input: CreativeChangeReviewInput & { changeId: number }) => {
      const { changeId: id, ...body } = input
      return client.campaigns.reviewCreativeChange(campaign.id, id, body as CreativeChangeReviewInput)
    },
    onSuccess: (saved, { action }) => {
      queryClient.setQueryData(detailKey, saved)
      void queryClient.invalidateQueries({ queryKey: ["ops-campaigns"] })
      toast.success(DONE[action])
      setRejecting(false)
      setReason("")
    },
    // Also after a refusal: someone else may have decided first, or the advertiser withdrew it.
    onError: (e) => void readAgain(outcomeUnknown(e)),
  })

  // What was on the card when they last looked. If it moves on, by a live update or a colleague, an open step closes:
  // a decision about one file must never land on the next.
  const onScreen: ArtworkOnScreen | null = state ? { changeId: state.change.id, name: state.change.new_name, step: state.step } : null
  const [was, setWas] = useState(onScreen)
  const [moved, setMoved] = useState<string | null>(null)
  if (!review.isPending && (was?.changeId !== onScreen?.changeId || was?.step !== onScreen?.step)) {
    setWas(onScreen)
    const note = was && artworkMoved(was, state, rejecting || loading)
    if (note) {
      setMoved(note)
      setRejecting(false)
      setLoading(false)
      setReason("")
    }
  }
  // A press just after other artwork took its place was meant for the one before.
  const replacedAt = useRef(0)
  const lastId = useRef(changeId)
  useEffect(() => {
    if (lastId.current !== undefined && lastId.current !== changeId) replacedAt.current = Date.now()
    lastId.current = changeId
  }, [changeId])

  if (!state || changeId === undefined) return null
  const { change } = state
  const file = change.new_file
  const old = campaign.creatives.find((c) => c.id === change.old_creative_id)
  // An error about the artwork before this one says nothing about this one.
  const error = review.variables?.changeId === changeId ? review.error : null
  // Until we know where it stands, nothing is pressed again.
  const unsure = error !== null && outcomeUnknown(error) && check !== "checked"
  const busy = review.isPending || unsure
  // Read at the press, not at the last render, so a fast second press finds the first.
  const taken = () => busy || queryClient.isMutating({ mutationKey }) > 0 || Date.now() - replacedAt.current < SECOND_PRESS_MS
  const act = (input: CreativeChangeReviewInput) => {
    if (taken()) return
    setMoved(null)
    review.mutate({ ...input, changeId })
  }

  return (
    <SectionCard title="New artwork" action={<StatusPill tone={state.tone}>{state.label}</StatusPill>}>
      <div className="space-y-4">
        <p className="text-sm [overflow-wrap:anywhere]">{state.detail}</p>
        {state.reason ? (
          <p className="whitespace-pre-line rounded-lg border bg-muted/50 px-3 py-2.5 text-sm [overflow-wrap:anywhere]">{state.reason}</p>
        ) : null}

        {file && state.step ? (
          <div className="grid gap-4 sm:grid-cols-2">
            {old ? (
              <figure className="min-w-0 space-y-1.5">
                <figcaption className="text-xs font-medium">On the campaign now</figcaption>
                <FilePreview key={old.id} url={client.campaigns.creativeFileUrl(campaign.id, old.id)} isVideo={old.resource_type === "video"} alt={change.old_name} />
                <p className="text-xs text-muted-foreground [overflow-wrap:anywhere]">{change.old_name}</p>
              </figure>
            ) : null}
            <figure className="min-w-0 space-y-1.5">
              <figcaption className="text-xs font-medium">New</figcaption>
              <FilePreview key={change.id} url={client.campaigns.creativeChangeFileUrl(campaign.id, change.id)} isVideo={file.resource_type === "video"} alt={change.new_name} />
              <p className="text-xs text-muted-foreground [overflow-wrap:anywhere]">
                {[change.new_name, file.content_type, file.duration_seconds ? `${Number(file.duration_seconds).toFixed(1)}s` : null]
                  .filter(Boolean)
                  .join(" · ")}
              </p>
            </figure>
          </div>
        ) : null}
        <p className="text-xs text-muted-foreground">
          {[`Sent ${formatDateTime(change.created_at)}`, change.reviewed_at ? `Reviewed ${formatDateTime(change.reviewed_at)}` : null]
            .filter(Boolean)
            .join(" · ")}
        </p>

        {moved ? (
          <p role="status" className="rounded-lg border border-amber-500/40 bg-amber-500/10 px-3 py-2.5 text-sm [overflow-wrap:anywhere]">
            {moved}
          </p>
        ) : null}
        {error ? (
          <div role="alert" className="flex flex-wrap items-center justify-between gap-2 rounded-lg border bg-muted/50 px-3 py-2.5 text-sm">
            <p className="min-w-0 flex-1 basis-48 [overflow-wrap:anywhere]">{opsArtworkProblem(error, formatApiError(error), check)}</p>
            {unsure && check === "unchecked" ? (
              <Button size="sm" variant="outline" onClick={() => void readAgain(true)}>
                Check again
              </Button>
            ) : null}
          </div>
        ) : null}

        {state.step === "review" && rejecting ? (
          <div className="space-y-3">
            <Textarea
              aria-label="Reason"
              placeholder="Why can't this artwork be used?"
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              maxLength={2000}
              rows={4}
              autoFocus
            />
            <p className="text-xs text-muted-foreground">
              The advertiser sees this text exactly as written, in the app and by email. The old artwork stays on.
            </p>
            <div className="flex flex-wrap gap-2">
              <Button
                variant="destructive"
                disabled={busy || reason.trim().length < 3}
                loading={review.isPending}
                loadingText="Rejecting…"
                onClick={() => act({ action: "reject", reason: reason.trim() })}
              >
                Reject new artwork
              </Button>
              <Button variant="ghost" disabled={busy} onClick={() => setRejecting(false)}>
                Cancel
              </Button>
            </div>
          </div>
        ) : state.step === "review" ? (
          <div className="flex flex-wrap gap-2">
            <Button
              disabled={busy || campaign.org_suspended}
              aria-describedby={campaign.org_suspended ? "artwork-org-suspended" : undefined}
              loading={review.isPending}
              loadingText="Approving…"
              onClick={() => act({ action: "approve" })}
            >
              Approve new artwork
            </Button>
            <Button
              variant="outline"
              disabled={busy}
              onClick={() => {
                if (taken()) return
                review.reset()
                setMoved(null)
                setRejecting(true)
              }}
            >
              Reject
            </Button>
            {campaign.org_suspended ? (
              <p id="artwork-org-suspended" className="basis-full text-sm text-muted-foreground">
                {ORG_SUSPENDED_APPROVE_ARTWORK}
              </p>
            ) : null}
          </div>
        ) : state.step === "load" ? (
          <Button
            disabled={busy}
            loading={review.isPending}
            loadingText="Saving…"
            onClick={() => {
              if (taken()) return
              review.reset()
              setMoved(null)
              setLoading(true)
            }}
          >
            Mark as loaded
          </Button>
        ) : null}
      </div>

      <AlertDialog open={loading && state.step === "load"} onOpenChange={setLoading}>
        <AlertDialogContent {...step.contentProps}>
          <AlertDialogHeader>
            <AlertDialogTitle>Is the new artwork on the screens?</AlertDialogTitle>
            <AlertDialogDescription>{LOADED_QUESTION}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Not yet</AlertDialogCancel>
            <AlertDialogAction
              onClick={(event) => {
                if (step.tooSoon()) return event.preventDefault()
                act({ action: "loaded" })
              }}
            >
              Yes, it&apos;s playing
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </SectionCard>
  )
}
