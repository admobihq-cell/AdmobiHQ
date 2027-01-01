"use client"

import Link from "next/link"
import { usePathname, useRouter, useSearchParams } from "next/navigation"
import { useState } from "react"
import { CalendarPlus, CirclePlus, Copy } from "lucide-react"
import {
  CAMPAIGN_COPY_LABELS,
  CAMPAIGN_COPY_MODES,
  campaignCopyModes,
  type CampaignCopyDto,
  type CampaignCopyMode,
  type CampaignDto,
} from "@workspace/ops-contracts"
import { COPY_HINTS, copyStep, requestedCopyMode } from "@workspace/ops-contracts/campaign-change-format"
import { shortTimestamp } from "@workspace/ops-contracts/campaign-flight"

import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@workspace/ui/components/alert-dialog"
import { BlockableButton } from "@workspace/ui/components/account-restriction"
import { Button } from "@workspace/ui/components/button"
import { Card, CardContent } from "@workspace/ui/components/card"
import { InsightNote } from "@workspace/ui/components/dashboard/notes"
import { useConfirmStep } from "@workspace/ui/hooks/use-confirm-step"
import { useCopyCampaign } from "@/lib/use-campaign-changes"
import { useOrgPermissions } from "@/lib/use-org"

const ICONS: Record<CampaignCopyMode, typeof Copy> = { duplicate: Copy, extend: CalendarPlus, add_budget: CirclePlus }

const draftPath = (id: number) => `/campaigns/new?id=${id}`

/** What went wrong with a copy, and how to find out more. */
function CopyProblem({ copier }: { copier: ReturnType<typeof useCopyCampaign> }) {
  if (!copier.problem) return null
  return (
    <div role="alert" className="grid gap-2 rounded-lg border bg-muted/50 px-3 py-2.5 text-sm">
      <p className="wrap-anywhere">{copier.problem}</p>
      {copier.drafts.map((draft) => (
        <Link key={draft.id} href={draftPath(draft.id)} className="font-medium text-primary underline-offset-4 wrap-anywhere hover:underline">
          Draft #{draft.id}, made {shortTimestamp(draft.created_at)}
        </Link>
      ))}
      {copier.checkAgain ? (
        <Button type="button" size="sm" variant="outline" className="w-fit" onClick={copier.checkAgain}>
          Check again
        </Button>
      ) : null}
    </div>
  )
}

/**
 * Duplicate, Extend and Add budget. Each asks first, then opens the normal wizard on the new draft. An email's "Run it
 * again" link (`?copy=duplicate`) opens the question too, and never makes a copy by itself.
 */
export function CampaignCopy({ campaign, copiesOn }: { campaign: CampaignDto; /** The `campaign_copies` flag. */ copiesOn: boolean }) {
  const router = useRouter()
  const pathname = usePathname()
  const requested = requestedCopyMode(useSearchParams().get("copy"))
  const { org, can } = useOrgPermissions()
  const step = useConfirmStep()
  const copier = useCopyCampaign(campaign)
  const [pressed, setPressed] = useState<CampaignCopyMode | null>(null)
  const [made, setMade] = useState<CampaignCopyDto | null>(null)

  // Until the role is known, nothing is offered or refused.
  if (!org) return null
  const allowed = copiesOn && can("campaigns:write")
  if (!allowed) {
    return requested ? (
      <InsightNote className="text-sm">
        {copiesOn
          ? "Your role can't make campaigns. Ask an admin to run this one again."
          : "Campaigns can't be copied right now. Create a new one instead."}
      </InsightNote>
    ) : null
  }

  const modes = campaignCopyModes(campaign)
  const mode = pressed ?? (requested && modes.includes(requested) ? requested : requested && "duplicate")
  const words = mode && copyStep(mode, can("campaigns:submit"))
  // Otherwise coming back from the draft would ask again.
  const forgetLink = () => requested && window.history.replaceState(null, "", pathname)

  function close() {
    if (copier.copying) return
    setPressed(null)
    setMade(null)
    forgetLink()
    copier.clear()
  }

  function openDraft(id: number) {
    forgetLink()
    router.push(draftPath(id))
  }

  return (
    <>
      {campaign.status === "draft" ? null : (
        <Card className="shadow-none">
          <CardContent className="p-4">
            <h2 className="text-sm font-semibold">Run more of this campaign</h2>
            <ul className="mt-1 divide-y">
              {CAMPAIGN_COPY_MODES.filter((m) => modes.includes(m)).map((m) => {
                const Icon = ICONS[m]
                return (
                  <li key={m} className="flex items-center justify-between gap-4 py-3 last:pb-0">
                    <p className="min-w-0 text-sm text-muted-foreground">{COPY_HINTS[m]}</p>
                    <BlockableButton type="button" size="sm" variant="outline" className="shrink-0" disabled={copier.busy} onClick={() => setPressed(m)}>
                      <Icon data-icon="inline-start" />
                      {CAMPAIGN_COPY_LABELS[m]}
                    </BlockableButton>
                  </li>
                )
              })}
            </ul>
            {/* Closing the question doesn't answer it, and the buttons stay off until it is answered. */}
            {mode === null && copier.problem ? (
              <div className="pt-3">
                <CopyProblem copier={copier} />
              </div>
            ) : null}
            {campaign.flight_phase === "completed" ? (
              <p className="border-t pt-3 text-xs text-muted-foreground">This campaign has ended, so it can&apos;t be extended.</p>
            ) : null}
          </CardContent>
        </Card>
      )}

      <AlertDialog open={mode !== null} onOpenChange={(open) => !open && close()}>
        <AlertDialogContent {...step.contentProps} className="max-h-[85vh] overflow-y-auto sm:max-w-md">
          {made ? (
            <>
              <AlertDialogHeader>
                <AlertDialogTitle>{made.existing ? "You already have a draft for this" : "Your draft is ready"}</AlertDialogTitle>
                <AlertDialogDescription className="wrap-anywhere">
                  {made.existing ? `We didn't make another. "${made.campaign.name}" is still open.` : `"${made.campaign.name}" is in your campaigns.`}
                  {made.warnings.length > 0 ? " Check this before you send it:" : ""}
                </AlertDialogDescription>
              </AlertDialogHeader>
              {made.warnings.length > 0 ? (
                <ul className="grid list-disc gap-1.5 pl-5 text-sm">
                  {made.warnings.map((warning) => (
                    <li key={warning} className="wrap-anywhere">
                      {warning}
                    </li>
                  ))}
                </ul>
              ) : null}
              <AlertDialogFooter>
                <AlertDialogCancel>Later</AlertDialogCancel>
                <Button type="button" onClick={() => openDraft(made.campaign.id)}>
                  Open the draft
                </Button>
              </AlertDialogFooter>
            </>
          ) : mode && words ? (
            <>
              <AlertDialogHeader>
                <AlertDialogTitle>{words.title}</AlertDialogTitle>
                <AlertDialogDescription asChild>
                  <div className="grid gap-2">
                    {words.body.map((line) => (
                      <p key={line}>{line}</p>
                    ))}
                  </div>
                </AlertDialogDescription>
              </AlertDialogHeader>
              {copier.mode === mode ? <CopyProblem copier={copier} /> : null}
              <AlertDialogFooter>
                <AlertDialogCancel disabled={copier.copying}>Cancel</AlertDialogCancel>
                <Button
                  type="button"
                  disabled={copier.busy}
                  // Also once it worked, until the draft opens.
                  loading={copier.busy && !copier.problem}
                  loadingText="Making the draft…"
                  onClick={() => {
                    if (step.tooSoon()) return
                    // Keeps the question up once the link's ?copy= is gone.
                    setPressed(mode)
                    copier.copy(mode, (result) => {
                      if (result.existing || result.warnings.length > 0) setMade(result)
                      else openDraft(result.campaign.id)
                    })
                  }}
                >
                  {copier.mode === mode && copier.drafts.length > 0 ? "Make another copy" : words.confirm}
                </Button>
              </AlertDialogFooter>
            </>
          ) : null}
        </AlertDialogContent>
      </AlertDialog>
    </>
  )
}
