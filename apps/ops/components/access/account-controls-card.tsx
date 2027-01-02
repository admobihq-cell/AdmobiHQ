"use client"

import { useState, type ReactNode } from "react"
import { useQueryClient } from "@tanstack/react-query"
import type { AccountHistoryDto, AccountRestrictionDto, RestrictionKind, RestrictionResultDto } from "@workspace/ops-contracts"
import { SUBJECT_RESTRICTIONS } from "@workspace/ops-contracts"
import { ACTION_LABELS, activeOf, blockOf, controlProblem, holdOf, LIFT_LABELS, restrictionLine, sendControl, stillSignedIn } from "@workspace/ops-contracts/account-control-ui"
import { formatApiError } from "@workspace/ops-api-client"

import { Button } from "@workspace/ui/components/button"
import { LiftDialog } from "@/components/access/lift-dialog"
import { RestrictDialog } from "@/components/access/restrict-dialog"
import type { AccessTarget } from "@/components/access/target"
import { SectionCard } from "@/components/ui/section-card"
import { StaffEmail } from "@/components/staff-email"
import { formatDateTime } from "@/lib/format"

type Notice = { text: string; bad?: boolean }

/** What is in force, and the buttons to change it. Only admins are shown this. */
export function AccountControlsCard({ target, page: given, warning }: { target: AccessTarget; page: AccountHistoryDto; /** Above the buttons, before someone presses one. */ warning?: ReactNode }) {
  const queryClient = useQueryClient()
  const [adding, setAdding] = useState<RestrictionKind | null>(null)
  const [lifting, setLifting] = useState<AccountRestrictionDto | null>(null)
  const [notice, setNotice] = useState<Notice | null>(null)
  const [signingOut, setSigningOut] = useState(false)
  /** The block after which their sessions are still open, or we don't know. Never another one, placed later by someone else. */
  const [stillInFor, setStillInFor] = useState<number | "new" | null>(null)
  /** Just placed. The page may not show it yet, or can't be read again while Clerk is down. */
  const [added, setAdded] = useState<AccountRestrictionDto[]>([])
  /** Ids just lifted, for the same reason. */
  const [lifted, setLifted] = useState<number[]>([])
  const unseen = added.filter((a) => !given.restrictions.some((r) => r.id === a.id))
  const page = { ...given, restrictions: [...unseen, ...given.restrictions].map((r) => (lifted.includes(r.id) ? { ...r, active: false } : r)) }

  const refresh = () => Promise.all(target.queryKeys.map((queryKey) => queryClient.invalidateQueries({ queryKey })))
  const block = blockOf(page)
  // No answer came back with an id: it is the block the page shows first.
  if (stillInFor === "new" && block) setStillInFor(block.id)
  const stillIn = block?.id === stillInFor
  const hold = holdOf(page)
  const can = target.deleted ? [] : SUBJECT_RESTRICTIONS[target.subject].filter((kind) => (kind === "payout_hold" ? !hold : !block))

  const placed = async (kind: RestrictionKind, result: RestrictionResultDto | null) => {
    setAdding(null)
    if (result) setAdded((now) => [result.restriction, ...now])
    setNotice({ text: kind === "payout_hold" ? "Payouts are on hold." : kind === "ban" ? "The ban is in place." : "The suspension is in place." })
    // No answer came back, so we don't know if they were signed out.
    if (kind !== "payout_hold") setStillInFor(target.signOut !== null && result?.signedOut !== true ? (result?.restriction.id ?? "new") : null)
    await refresh()
  }

  const signOut = async () => {
    if (!target.signOut || signingOut) return
    setSigningOut(true)
    setNotice(null)
    const outcome = await sendControl({ send: target.signOut, read: async () => false, seen: (done) => done })
    if (outcome.state === "done" && outcome.value?.signedOut) {
      setStillInFor(null)
      setNotice({ text: "Signed out everywhere." })
    } else if (outcome.state === "refused") setNotice({ text: controlProblem(outcome, formatApiError)!, bad: true })
    else if (outcome.state === "done") setNotice({ text: "We couldn't end every session. Try again in a moment.", bad: true })
    else setNotice({ text: "We lost the connection, so we don't know if they were signed out. You can try again: it does no harm.", bad: true })
    setSigningOut(false)
    void refresh()
  }

  return (
    <SectionCard title="Access">
      <div className="space-y-4">
        {activeOf(page).length === 0 ? <p className="text-sm text-muted-foreground">Nothing is restricted.</p> : null}
        {activeOf(page).map((r) => (
          <div key={r.id} className="space-y-2 rounded-lg border border-destructive/40 bg-destructive/5 px-3 py-2.5 text-sm">
            <p className="font-medium">{restrictionLine(r)}</p>
            <p className="whitespace-pre-line [overflow-wrap:anywhere]">
              <span className="text-muted-foreground">Staff only: </span>
              {r.reason}
            </p>
            {r.publicMessage ? (
              <p className="whitespace-pre-line [overflow-wrap:anywhere]">
                <span className="text-muted-foreground">They read: </span>
                {r.publicMessage}
              </p>
            ) : null}
            <p className="text-xs text-muted-foreground [overflow-wrap:anywhere]">
              <StaffEmail email={r.createdByEmail} />, {formatDateTime(r.createdAt)}
            </p>
            <Button size="sm" variant="outline" onClick={() => setLifting(r)}>
              {LIFT_LABELS[r.kind]}
            </Button>
          </div>
        ))}

        {stillIn ? (
          <div role="alert" className="space-y-2 rounded-lg border border-amber-500/40 bg-amber-500/10 px-3 py-2.5 text-sm">
            <p className="font-medium">{stillSignedIn(target.subject).title}</p>
            <p>{stillSignedIn(target.subject).body}</p>
            <Button size="sm" variant="outline" onClick={() => void signOut()} loading={signingOut} loadingText="Signing out…">
              Try again
            </Button>
          </div>
        ) : null}
        {notice ? (
          <p role={notice.bad ? "alert" : "status"} className="rounded-lg border bg-muted/50 px-3 py-2.5 text-sm [overflow-wrap:anywhere]">
            {notice.text}
          </p>
        ) : null}

        {warning}
        <div className="flex flex-wrap gap-2">
          {can.map((kind) => (
            <Button
              key={kind}
              variant={kind === "ban" ? "destructive" : "outline"}
              onClick={() => {
                setNotice(null)
                setAdding(kind)
              }}
            >
              {ACTION_LABELS[kind]}
            </Button>
          ))}
          {target.signOut && !stillIn ? (
            <Button variant="outline" onClick={() => void signOut()} loading={signingOut} loadingText="Signing out…">
              Sign out everywhere
            </Button>
          ) : null}
        </div>
      </div>

      {adding ? <RestrictDialog key={adding} target={target} kind={adding} before={page} onClose={() => setAdding(null)} onDone={(result) => placed(adding, result)} /> : null}
      {lifting ? (
        <LiftDialog
          key={lifting.id}
          target={target}
          restriction={lifting}
          onClose={() => setLifting(null)}
          onDone={async () => {
            setLifting(null)
            setLifted((now) => [...now, lifting.id])
            if (lifting.kind !== "payout_hold") setStillInFor(null)
            setNotice({ text: lifting.kind === "payout_hold" ? "Payouts are released." : lifting.kind === "ban" ? "The ban is lifted." : "The suspension is lifted." })
            await refresh()
          }}
        />
      ) : null}
    </SectionCard>
  )
}
