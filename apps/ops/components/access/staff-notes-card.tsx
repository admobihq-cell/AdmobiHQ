"use client"

import { useState } from "react"
import { useQueryClient } from "@tanstack/react-query"
import type { AccountHistoryDto, AccountNoteKind } from "@workspace/ops-contracts"
import { NOTE_UNSEEN, sawNote } from "@workspace/ops-contracts/account-control-ui"

import { Badge } from "@workspace/ui/components/badge"
import { Button } from "@workspace/ui/components/button"
import { ControlProblem, WordsField } from "@/components/access/control-bits"
import type { AccessTarget } from "@/components/access/target"
import { useControl } from "@/components/access/use-control"
import { StaffEmail } from "@/components/staff-email"
import { SectionCard, SectionEmpty } from "@/components/ui/section-card"
import { formatDateTime } from "@/lib/format"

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
export function StaffNotesCard({ target, page }: { target: AccessTarget; page: AccountHistoryDto }) {
  const queryClient = useQueryClient()
  const control = useControl()
  const [kind, setKind] = useState<AccountNoteKind | null>(null)
  const [body, setBody] = useState("")
  const [done, setDone] = useState<string | null>(null)
  const words = kind ? WORDS[kind] : null

  const close = () => {
    setKind(null)
    setBody("")
    control.reset()
  }

  return (
    <SectionCard title="Notes and warnings" count={page.notes.length} flush>
      <div className="space-y-3 border-b px-4 py-4">
        {words && kind ? (
          <form
            className="space-y-3"
            onSubmit={(event) => {
              event.preventDefault()
              if (body.trim().length < 3 || control.recheck) return
              const note = { kind, body: body.trim() }
              control.run({
                send: () => target.addNote(note),
                read: target.read,
                seen: sawNote(page, note),
                unseen: NOTE_UNSEEN,
                onDone: async () => {
                  close()
                  setDone(words.done)
                  await Promise.all(target.queryKeys.map((queryKey) => queryClient.invalidateQueries({ queryKey })))
                },
              })
            }}
          >
            <WordsField label={words.label} hint={words.hint(target.subject === "org")} value={body} onChange={setBody} maxLength={2000} disabled={control.busy} />
            <ControlProblem control={control} />
            <div className="flex flex-wrap gap-2">
              <Button type="submit" disabled={body.trim().length < 3 || !!control.recheck} loading={control.busy} loadingText="Sending…">
                {words.send}
              </Button>
              <Button type="button" variant="ghost" onClick={close} disabled={control.busy}>
                Cancel
              </Button>
            </div>
          </form>
        ) : (
          <div className="flex flex-wrap gap-2">
            {(["note", "warning"] as const).map((k) => (
              <Button
                key={k}
                size="sm"
                variant="outline"
                onClick={() => {
                  setDone(null)
                  setKind(k)
                }}
              >
                {WORDS[k].open}
              </Button>
            ))}
          </div>
        )}
        {done ? (
          <p role="status" className="text-sm">
            {done}
          </p>
        ) : null}
      </div>
      {page.notes.length === 0 ? (
        <SectionEmpty>Nothing written yet.</SectionEmpty>
      ) : (
        <ul className="max-h-[420px] divide-y overflow-y-auto">
          {page.notes.map((note) => (
            <li key={note.id} className="space-y-1 px-4 py-3 text-sm">
              {note.kind === "warning" ? <Badge variant="secondary">Warning, sent to them</Badge> : null}
              <p className="whitespace-pre-line [overflow-wrap:anywhere]">{note.body}</p>
              <p className="text-xs text-muted-foreground [overflow-wrap:anywhere]">
                <StaffEmail email={note.authorEmail} />, {formatDateTime(note.createdAt)}
              </p>
            </li>
          ))}
        </ul>
      )}
    </SectionCard>
  )
}
