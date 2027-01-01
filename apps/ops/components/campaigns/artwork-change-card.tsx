"use client"

import { useState } from "react"
import { useMutation, useQueryClient } from "@tanstack/react-query"
import { toast } from "sonner"
import type { CreativeChangeReviewInput, OpsCampaignDto } from "@workspace/ops-contracts"
import {
  LOADED_QUESTION,
  opsArtworkProblem,
  opsArtworkState,
  outcomeUnknown,
  type SendCheck,
} from "@workspace/ops-contracts/campaign-change-format"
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
  async function readAgain() {
    setCheck("checking")
    try {
      queryClient.setQueryData(detailKey, await client.campaigns.get(campaign.id))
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
    onError: () => void readAgain(),
  })

  if (!state || changeId === undefined) return null
  const { change } = state
  const file = change.new_file
  const old = campaign.creatives.find((c) => c.id === change.old_creative_id)
  // Until we know where it stands, nothing is pressed again.
  const unsure = review.error !== null && outcomeUnknown(review.error) && check !== "checked"
  const busy = review.isPending || unsure
  // Read at the press, not at the last render, so a fast second press finds the first.
  const taken = () => busy || queryClient.isMutating({ mutationKey }) > 0
  const act = (input: CreativeChangeReviewInput) => {
    if (!taken()) review.mutate({ ...input, changeId })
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

        {review.error ? (
          <div role="alert" className="flex flex-wrap items-center justify-between gap-2 rounded-lg border bg-muted/50 px-3 py-2.5 text-sm">
            <p className="min-w-0 flex-1 basis-48 [overflow-wrap:anywhere]">{opsArtworkProblem(review.error, formatApiError(review.error), check)}</p>
            {unsure && check === "unchecked" ? (
              <Button size="sm" variant="outline" onClick={() => void readAgain()}>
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
            <Button disabled={busy} loading={review.isPending} loadingText="Approving…" onClick={() => act({ action: "approve" })}>
              Approve new artwork
            </Button>
            <Button
              variant="outline"
              disabled={busy}
              onClick={() => {
                review.reset()
                setRejecting(true)
              }}
            >
              Reject
            </Button>
          </div>
        ) : state.step === "load" ? (
          <Button
            disabled={busy}
            loading={review.isPending}
            loadingText="Saving…"
            onClick={() => {
              review.reset()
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
