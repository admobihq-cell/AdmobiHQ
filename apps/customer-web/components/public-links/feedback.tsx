"use client"

import { useMutation } from "@tanstack/react-query"
import { useState } from "react"
import { FEEDBACK_SCORES, feedbackProblem } from "@workspace/ops-contracts/public-links"

import { Button } from "@workspace/ui/components/button"
import { Label } from "@workspace/ui/components/label"
import { Textarea } from "@workspace/ui/components/textarea"

import { PublicMessage, PublicPage, usePublicLink } from "@/components/public-links/public-page"
import { publicLinkFetch, statusOf } from "@/lib/public-links-client"

type FeedbackLink = { campaignName: string; answered: boolean }
const COMMENT_MAX = 1000

export function PublicFeedback({ token }: { token: string }) {
  const resource = `campaign-feedback/${token}`
  const query = usePublicLink<FeedbackLink>("feedback", resource)
  const [score, setScore] = useState<number | null>(null)
  const [comment, setComment] = useState("")
  const [problem, setProblem] = useState<string | null>(null)
  const send = useMutation({
    mutationFn: () => publicLinkFetch(resource, { score, ...(comment.trim() ? { comment: comment.trim() } : {}) }),
    onMutate: () => setProblem(null),
    onError: async (error) => {
      const status = statusOf(error)
      // The answer may have arrived even though we didn't hear back, or from another tab.
      const now = status === 429 ? null : await query.refetch()
      if (now?.data?.answered && !now.isError) return
      setProblem(feedbackProblem(status, error.message, Boolean(now && !now.isError)))
    },
  })

  return (
    <PublicPage page="feedback" query={query}>
      {({ campaignName, answered }) =>
        answered || send.isSuccess ? (
          <PublicMessage title="Thank you" body={`We have your answer about "${campaignName}". You can close this page.`} />
        ) : (
          <form
            className="grid gap-6"
            onSubmit={(e) => {
              e.preventDefault()
              if (score === null) setProblem("Choose how it went first.")
              else if (!send.isPending) send.mutate()
            }}
          >
            <div className="grid gap-1.5">
              <h1 className="text-2xl font-semibold tracking-tight">How did it go?</h1>
              <p className="text-muted-foreground wrap-anywhere">Your campaign &quot;{campaignName}&quot; has ended. Your answer goes to the Admobi team.</p>
            </div>
            <fieldset className="grid gap-2" disabled={send.isPending}>
              <legend className="mb-2 text-sm font-medium">Your score</legend>
              <div className="grid grid-cols-5 gap-2">
                {FEEDBACK_SCORES.map((s) => (
                  <label
                    key={s.score}
                    className="flex min-h-18 cursor-pointer flex-col items-center justify-center gap-0.5 rounded-lg border px-1 text-center transition-colors hover:bg-muted/60 has-checked:border-primary has-checked:bg-primary/10 has-focus-visible:ring-3 has-focus-visible:ring-ring/50"
                  >
                    <input
                      type="radio"
                      name="score"
                      value={s.score}
                      checked={score === s.score}
                      onChange={() => {
                        setScore(s.score)
                        setProblem(null)
                      }}
                      className="sr-only"
                    />
                    <span className="text-lg font-semibold tabular-nums">{s.score}</span>
                    <span className="text-xs text-muted-foreground">{s.label}</span>
                  </label>
                ))}
              </div>
            </fieldset>
            <div className="grid gap-2">
              <Label htmlFor="comment">Anything you want to tell us? (optional)</Label>
              <Textarea id="comment" rows={4} maxLength={COMMENT_MAX} value={comment} disabled={send.isPending} onChange={(e) => setComment(e.target.value)} />
              {comment.length > COMMENT_MAX - 100 ? (
                <p className="text-xs text-muted-foreground">
                  {comment.length} of {COMMENT_MAX} characters
                </p>
              ) : null}
            </div>
            <div className="grid gap-3">
              <p role="alert" className="text-sm text-destructive empty:hidden">
                {problem}
              </p>
              <Button type="submit" className="h-11 justify-self-start" loading={send.isPending} loadingText="Sending…">
                Send
              </Button>
            </div>
          </form>
        )
      }
    </PublicPage>
  )
}
