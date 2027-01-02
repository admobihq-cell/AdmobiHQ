"use client"

import { useAuth } from "@clerk/nextjs"
import { useState, useSyncExternalStore } from "react"
import { Check, Copy, Link2, Share2 } from "lucide-react"
import { CANCEL_QUESTION, COPY_NOW, SHARE_INTRO, canShareReport, shareLinkRows } from "@workspace/ops-contracts/report-sharing-ui"

import { BlockableButton, useBlockedReason } from "@workspace/ui/components/account-restriction"
import { ApiErrorBanner } from "@workspace/ui/components/api-error-banner"
import { Button } from "@workspace/ui/components/button"
import { StatusPill } from "@workspace/ui/components/dashboard/status-pill"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@workspace/ui/components/dialog"
import { Input } from "@workspace/ui/components/input"
import { Skeleton } from "@workspace/ui/components/skeleton"
import { useConfirmStep } from "@workspace/ui/hooks/use-confirm-step"

import { reportSharing } from "@/lib/report-share-client"
import { usePlatformFlag } from "@/lib/use-platform-flag"
import { useOrgPermissions } from "@/lib/use-org"

/** Links that let someone without an account open this report. */
export function ReportShare({ campaign }: { campaign: { id: number; name: string; status: string; startsOn: string | null; endsOn: string | null } }) {
  const on = usePlatformFlag("campaign_reports")
  const { can } = useOrgPermissions()
  if (!on || !canShareReport(campaign) || !can("reports:read")) return null
  return <ShareLinks key={campaign.id} campaign={campaign} canChange={can("campaigns:write")} />
}

function ShareLinks({ campaign, canChange }: { campaign: { id: number; name: string }; canChange: boolean }) {
  const { getToken } = useAuth()
  const [store] = useState(() => reportSharing(getToken, campaign.id))
  const state = useSyncExternalStore(store.subscribe, store.get, store.get)
  const blocked = useBlockedReason()
  const [open, setOpen] = useState(false)
  /** The link they're asked about. The question takes over the dialog, so there are never two on top of each other. */
  const [asking, setAsking] = useState<number | null>(null)
  const step = useConfirmStep()
  const rows = shareLinkRows(state.links, new Date(), { suspended: blocked !== null })

  /** Each of these puts other buttons under the pointer, so a slow double click must not press one of those too. */
  function ask(id: number | null) {
    step.arm()
    setAsking(id)
  }

  async function make() {
    if (step.tooSoon()) return
    await store.make()
    step.arm()
  }

  async function cancel() {
    if (asking === null || step.tooSoon()) return
    await store.cancel(asking)
    ask(null)
  }

  function close() {
    if (asking === null) setOpen(false)
    // The question is shorter, so the second click of a double click can land outside it.
    else if (state.cancelling === null && !step.tooSoon()) ask(null)
  }

  return (
    <>
      <Button
        variant="outline"
        size="sm"
        onClick={() => {
          store.clearProblem()
          void store.load()
          setOpen(true)
        }}
      >
        <Link2 aria-hidden />
        Share link
      </Button>

      <Dialog open={open} onOpenChange={(next) => !next && close()}>
        <DialogContent {...step.contentProps} className="max-h-[85vh] overflow-y-auto sm:max-w-lg">
          {asking === null ? (
            <>
              <DialogHeader>
                <DialogTitle>Share this report</DialogTitle>
                <DialogDescription>{SHARE_INTRO}</DialogDescription>
              </DialogHeader>

              {state.made ? <NewLink key={state.made.id} url={state.made.url} name={campaign.name} /> : null}

              {state.problem ? (
                <div role="alert" className="grid gap-2 rounded-lg border bg-muted/50 px-3 py-2.5 text-sm">
                  <p>{state.problem}</p>
                  {state.unsure ? (
                    <Button type="button" size="sm" variant="outline" className="w-fit" loading={state.busy} onClick={() => void store.checkAgain()}>
                      Check again
                    </Button>
                  ) : null}
                </div>
              ) : null}

              {state.status === "error" ? (
                <ApiErrorBanner message="We couldn't load the links." onRetry={() => void store.load()} />
              ) : state.status === "loading" ? (
                <div className="grid gap-2" role="status" aria-label="Loading the links">
                  <Skeleton className="h-12 w-full" />
                  <Skeleton className="h-12 w-full" />
                </div>
              ) : (
                <>
                  {canChange ? (
                    <BlockableButton
                      type="button"
                      variant={state.made ? "outline" : "default"}
                      className="w-fit"
                      disabled={state.unsure}
                      loading={state.busy && !state.unsure}
                      loadingText="Making the link…"
                      onClick={() => void make()}
                    >
                      {state.made ? "Make another link" : "Make a link"}
                    </BlockableButton>
                  ) : (
                    <p className="text-sm text-muted-foreground">Your role can see these links, but can&apos;t make or cancel them.</p>
                  )}
                  {/* The banner with the reason is behind this dialog. */}
                  {canChange && blocked ? <p className="text-sm text-muted-foreground">{blocked} You can still cancel a link.</p> : null}
                  <section className="grid gap-1">
                    <h3 className="text-sm font-semibold">Links</h3>
                    {rows.length === 0 ? (
                      <p className="text-sm text-muted-foreground">No links yet.</p>
                    ) : (
                      <ul className="divide-y">
                        {rows.map((row) => (
                          <li key={row.id} className="flex min-h-14 items-center gap-3 py-2">
                            <div className="min-w-0 flex-1">
                              <p className="text-sm wrap-anywhere">{row.title}</p>
                              <p className="text-xs text-muted-foreground">{row.detail}</p>
                            </div>
                            <StatusPill tone={row.tone}>{row.label}</StatusPill>
                            {row.active && canChange ? (
                              <Button
                                type="button"
                                size="sm"
                                variant="outline"
                                aria-label={`Cancel the link ${row.title.toLowerCase()}`}
                                onClick={() => {
                                  store.clearProblem()
                                  ask(row.id)
                                }}
                              >
                                Cancel
                              </Button>
                            ) : null}
                          </li>
                        ))}
                      </ul>
                    )}
                  </section>
                </>
              )}
            </>
          ) : (
            <>
              <DialogHeader>
                <DialogTitle>{CANCEL_QUESTION.title}</DialogTitle>
                <DialogDescription>{CANCEL_QUESTION.body}</DialogDescription>
              </DialogHeader>
              <DialogFooter>
                <Button type="button" variant="outline" disabled={state.cancelling !== null} onClick={() => !step.tooSoon() && ask(null)}>
                  {CANCEL_QUESTION.keep}
                </Button>
                <Button type="button" variant="destructive" loading={state.cancelling !== null} loadingText="Cancelling…" onClick={() => void cancel()}>
                  {CANCEL_QUESTION.confirm}
                </Button>
              </DialogFooter>
            </>
          )}
        </DialogContent>
      </Dialog>
    </>
  )
}

function NewLink({ url, name }: { url: string; name: string }) {
  const [copied, setCopied] = useState<boolean | null>(null)
  return (
    <div className="grid gap-3 rounded-lg border bg-muted/40 p-3">
      <div className="grid gap-1">
        <p className="text-sm font-medium">Your link is ready</p>
        <p className="text-sm text-muted-foreground">{COPY_NOW}</p>
      </div>
      <Input readOnly value={url} aria-label="Link to the report" className="font-mono text-xs" onFocus={(e) => e.currentTarget.select()} />
      <div className="flex flex-wrap gap-2">
        <Button
          type="button"
          size="sm"
          onClick={() =>
            // Missing on a page that isn't https.
            void Promise.resolve(navigator.clipboard?.writeText(url) ?? Promise.reject(new Error("no clipboard"))).then(
              () => setCopied(true),
              () => setCopied(false),
            )
          }
        >
          {copied ? <Check aria-hidden /> : <Copy aria-hidden />}
          {copied ? "Copied" : "Copy link"}
        </Button>
        {typeof navigator !== "undefined" && "share" in navigator ? (
          // Closing the share menu rejects too, so there's nothing to report.
          <Button type="button" size="sm" variant="outline" onClick={() => void navigator.share({ title: `Report: ${name}`, url }).catch(() => {})}>
            <Share2 aria-hidden />
            Share
          </Button>
        ) : null}
      </div>
      <p role="status" className="text-sm empty:hidden">
        {copied === false ? "We couldn't copy it. Select the address above and copy it yourself." : null}
      </p>
    </div>
  )
}
