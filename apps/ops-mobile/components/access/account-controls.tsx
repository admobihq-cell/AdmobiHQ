import { Button, Card, CardHeader, Divided, Notice, Sheet, Text, type as typeScale, useUi } from "@workspace/mobile-ui"
import type { AccessTarget } from "@workspace/ops-api-client"
import { formatDateTime, SUBJECT_RESTRICTIONS, type AccountHistoryDto, type AccountNoteKind, type AccountRestrictionDto, type RestrictionKind, type RestrictionResultDto } from "@workspace/ops-contracts"
import { ACTION_LABELS, activeOf, blockOf, controlProblem, holdOf, LIFT_LABELS, NOTE_UNSEEN, restrictionLine, sawNote, sendControl, stillSignedIn } from "@workspace/ops-contracts/account-control-ui"
import { useState, type ReactNode } from "react"
import { View } from "react-native"

import { ControlProblem, WordsField } from "@/components/access/control-bits"
import { LiftSheet } from "@/components/access/lift-sheet"
import { RestrictSheet } from "@/components/access/restrict-sheet"
import { useControl } from "@/components/access/use-control"
import { formatOpsError } from "@/lib/format-error"
import { API_URL } from "@/lib/ops-client"

type Props = { target: AccessTarget; page: AccountHistoryDto; refresh: () => Promise<unknown> }

/** What is in force, and the buttons to change it. Only admins are shown this. */
export function AccountControls({ target, page: given, refresh, warning }: Props & { warning?: ReactNode }) {
  const [adding, setAdding] = useState<RestrictionKind | null>(null)
  const [lifting, setLifting] = useState<AccountRestrictionDto | null>(null)
  const [notice, setNotice] = useState<{ text: string; bad?: boolean } | null>(null)
  const [signingOut, setSigningOut] = useState(false)
  /** The block after which their sessions are still open, or we don't know. Never another one, placed later by someone else. */
  const [stillInFor, setStillInFor] = useState<number | "new" | null>(null)
  /** Just placed. The page may not show it yet, or can't be read again while Clerk is down. */
  const [added, setAdded] = useState<AccountRestrictionDto[]>([])
  /** Ids just lifted, for the same reason. */
  const [lifted, setLifted] = useState<number[]>([])
  const unseen = added.filter((a) => !given.restrictions.some((r) => r.id === a.id))
  const page = { ...given, restrictions: [...unseen, ...given.restrictions].map((r) => (lifted.includes(r.id) ? { ...r, active: false } : r)) }

  const block = blockOf(page)
  // No answer came back with an id: it is the block the page shows first.
  if (stillInFor === "new" && block) setStillInFor(block.id)
  const stillIn = block?.id === stillInFor
  const hold = holdOf(page)
  const can = target.deleted ? [] : SUBJECT_RESTRICTIONS[target.subject].filter((kind) => (kind === "payout_hold" ? !hold : !block))
  const open = activeOf(page)
  const unsigned = stillSignedIn(target.subject)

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
    } else if (outcome.state === "refused") setNotice({ text: controlProblem(outcome, (e) => formatOpsError(e, API_URL))!, bad: true })
    else if (outcome.state === "done") setNotice({ text: "We couldn't end every session. Try again in a moment.", bad: true })
    else setNotice({ text: "We lost the connection, so we don't know if they were signed out. You can try again: it does no harm.", bad: true })
    setSigningOut(false)
    void refresh()
  }

  return (
    <Card style={{ gap: 12 }}>
      <Text style={typeScale.heading} accessibilityRole="header">
        Access
      </Text>
      {open.length === 0 ? <Muted>Nothing is restricted.</Muted> : null}
      {open.map((r) => (
        <View key={r.id} style={{ gap: 8 }}>
          <Notice icon="slash" title={restrictionLine(r)} detail={`Staff only: ${r.reason}${r.publicMessage ? `\nThey read: ${r.publicMessage}` : ""}\n${r.createdByEmail}, ${formatDateTime(r.createdAt)}`} />
          <Button kind="secondary" size="medium" label={LIFT_LABELS[r.kind]} onPress={() => setLifting(r)} />
        </View>
      ))}
      {stillIn ? (
        <View style={{ gap: 8 }} accessibilityRole="alert">
          <Notice tone="review" title={unsigned.title} detail={unsigned.body} />
          <Button kind="secondary" size="medium" label="Try again" loading={signingOut} onPress={() => void signOut()} />
        </View>
      ) : null}
      {notice ? (
        <View accessibilityLiveRegion="polite">
          <Notice tone={notice.bad ? "review" : "good"} icon={notice.bad ? "alert-circle" : "check"} title={notice.text} />
        </View>
      ) : null}
      {warning}
      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
        {can.map((kind) => (
          <Button
            key={kind}
            size="medium"
            kind={kind === "ban" ? "dangerSoft" : "secondary"}
            label={ACTION_LABELS[kind]}
            onPress={() => {
              setNotice(null)
              setAdding(kind)
            }}
          />
        ))}
        {target.signOut && !stillIn ? <Button size="medium" kind="secondary" label="Sign out everywhere" loading={signingOut} onPress={() => void signOut()} /> : null}
      </View>
      {adding ? <RestrictSheet key={adding} target={target} kind={adding} before={page} onClose={() => setAdding(null)} onDone={(result) => placed(adding, result)} /> : null}
      {lifting ? (
        <LiftSheet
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
    </Card>
  )
}

const WORDS: Record<AccountNoteKind, { open: string; label: string; hint: (org: boolean) => string; send: string; done: string }> = {
  note: { open: "Add a note", label: "Note, for staff only", hint: () => "They never see this.", send: "Save note", done: "Note saved." },
  warning: {
    open: "Send a warning",
    label: "Warning they will read",
    hint: (org) => `Sent word for word, in the app and by email${org ? ", to everyone who runs the organization" : ""}. Nothing is blocked.`,
    send: "Send warning",
    done: "Warning sent.",
  },
}

/** Notes between staff, and warnings sent to the person or organization. */
export function StaffNotes({ target, page, refresh }: Props) {
  const control = useControl()
  const [kind, setKind] = useState<AccountNoteKind | null>(null)
  const [body, setBody] = useState("")
  const [done, setDone] = useState<string | null>(null)
  const words = kind ? WORDS[kind] : null

  const close = () => {
    if (control.busy) return
    setKind(null)
    setBody("")
    control.reset()
  }
  const send = () => {
    if (!kind || !words || body.trim().length < 3 || control.recheck) return
    const note = { kind, body: body.trim() }
    control.run({
      send: () => target.addNote(note),
      read: target.read,
      seen: sawNote(page, note),
      unseen: NOTE_UNSEEN,
      onDone: async () => {
        setKind(null)
        setBody("")
        setDone(words.done)
        await refresh()
      },
    })
  }

  return (
    <Card flush>
      <CardHeader title="Notes and warnings" />
      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8, paddingHorizontal: 14, paddingBottom: 12 }}>
        {(["note", "warning"] as const).map((k) => (
          <Button
            key={k}
            size="medium"
            kind="secondary"
            label={WORDS[k].open}
            onPress={() => {
              setDone(null)
              setKind(k)
            }}
          />
        ))}
      </View>
      {done ? (
        <View style={{ paddingHorizontal: 14, paddingBottom: 12 }} accessibilityLiveRegion="polite">
          <Text style={typeScale.body}>{done}</Text>
        </View>
      ) : null}
      {page.notes.length === 0 ? (
        <View style={{ paddingHorizontal: 14, paddingBottom: 14 }}>
          <Muted>Nothing written yet.</Muted>
        </View>
      ) : (
        <Divided>
          {page.notes.map((note) => (
            <Entry key={note.id} title={note.body} detail={`${note.kind === "warning" ? "Warning, sent to them\n" : ""}${note.authorEmail}, ${formatDateTime(note.createdAt)}`} />
          ))}
        </Divided>
      )}
      <Sheet
        visible={kind !== null}
        onClose={close}
        title={words?.open ?? ""}
        footer={
          words ? (
            <>
              <Button label={words.send} loading={control.busy} disabled={body.trim().length < 3 || !!control.recheck} onPress={send} />
              <Button kind="text" label="Cancel" disabled={control.busy} onPress={close} />
            </>
          ) : undefined
        }
      >
        {words ? <WordsField label={words.label} hint={words.hint(target.subject === "org")} value={body} onChange={setBody} maxLength={2000} disabled={control.busy} /> : null}
        <ControlProblem control={control} />
      </Sheet>
    </Card>
  )
}

/** Everything staff did and what happened on the account, newest first. Holds private reasons, so admins only. */
export function StaffHistory({ title = "History", page }: { title?: string; page: AccountHistoryDto }) {
  return (
    <Card flush>
      <CardHeader title={title} />
      <Divided>
        {page.timeline.map((item) => (
          <Entry key={item.id} title={item.title} body={item.detail} detail={[item.actorEmail, formatDateTime(item.at)].filter(Boolean).join(", ")} />
        ))}
      </Divided>
    </Card>
  )
}

function Entry({ title, body, detail }: { title: string; body?: string | null; detail: string }) {
  const ui = useUi()
  return (
    <View style={{ gap: 2, paddingHorizontal: 14, paddingVertical: 10 }}>
      <Text style={typeScale.body}>{title}</Text>
      {body ? <Text style={{ ...typeScale.body, color: ui.muted }}>{body}</Text> : null}
      <Text style={{ ...typeScale.meta, color: ui.muted }}>{detail}</Text>
    </View>
  )
}

function Muted({ children }: { children: string }) {
  const ui = useUi()
  return <Text style={{ ...typeScale.body, color: ui.muted }}>{children}</Text>
}
