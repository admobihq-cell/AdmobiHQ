"use client"

import { useState, useTransition } from "react"
import { useRouter } from "next/navigation"
import { toast } from "sonner"
import { canResume, isPauseOverdue, PAUSE_COPY, type OpsAccess, type PauseDto } from "@workspace/ops-contracts"

import { Button } from "@workspace/ui/components/button"
import { Card } from "@workspace/ui/components/card"
import { StatusPill } from "@workspace/ui/components/dashboard/status-pill"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@workspace/ui/components/dialog"
import { Label } from "@workspace/ui/components/label"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@workspace/ui/components/select"
import { Textarea } from "@workspace/ui/components/textarea"

import { formatWhen } from "@/lib/format-when"
import { useOpsClient } from "@/lib/ops-client"

const REMINDERS = [
  { value: "none", label: "Don't remind us" },
  { value: "1", label: "In 1 hour" },
  { value: "4", label: "In 4 hours" },
  { value: "24", label: "Tomorrow at this time" },
  { value: "72", label: "In 3 days" },
]

const messageOf = (error: unknown) => (error instanceof Error ? error.message : "That didn't save. Try again.")

export function PauseSwitchesView({ pauses, access }: { pauses: PauseDto[]; access: OpsAccess }) {
  const [open, setOpen] = useState<PauseDto | null>(null)

  return (
    <div className="space-y-6">
      <div className="space-y-1">
        <h2 className="text-xl font-semibold tracking-tight">Pause switches</h2>
        <p className="max-w-2xl text-sm text-muted-foreground">
          Stop part of Admobi for everyone. It takes effect straight away, and the team is told by email.
        </p>
      </div>

      <Card className="gap-0 divide-y py-0">
        {pauses.map((pause) => {
          const copy = PAUSE_COPY[pause.key]
          const resumable = canResume(access, pause.key)
          return (
            <div key={pause.key} className="flex flex-wrap items-start gap-x-6 gap-y-3 p-4 sm:p-5">
              <div className="min-w-0 flex-1 basis-64 space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  <h3 className="text-sm font-semibold">{copy.label}</h3>
                  <StatusPill tone={!pause.paused ? "good" : isPauseOverdue(pause) ? "serious" : "warning"}>
                    {pause.paused ? "Paused" : "Running"}
                  </StatusPill>
                </div>
                <p className="max-w-xl text-sm text-muted-foreground">{copy.stops}</p>
                {pause.paused ? (
                  <div className="space-y-1 pt-1 text-sm">
                    <p className="break-words">
                      <span className="text-muted-foreground">Why:</span> {pause.reason}
                    </p>
                    <p className="break-words">
                      <span className="text-muted-foreground">People see:</span> {pause.message}
                    </p>
                  </div>
                ) : null}
                {pause.changed_by_email && pause.changed_at ? (
                  <p className="text-xs text-muted-foreground">
                    {pause.paused ? "Paused" : "Last resumed"} by {pause.changed_by_email} ·{" "}
                    {formatWhen(new Date(pause.changed_at))}
                    {pause.remind_at ? ` · Reminder ${formatWhen(new Date(pause.remind_at))}` : ""}
                  </p>
                ) : null}
                {pause.paused && !resumable ? (
                  <p className="text-xs text-muted-foreground">Your role can&apos;t start this again. Ask an admin.</p>
                ) : null}
              </div>
              <Button
                variant={pause.paused ? "default" : "outline"}
                disabled={pause.paused && !resumable}
                aria-label={`${pause.paused ? "Resume" : "Pause"} ${copy.label.toLowerCase()}`}
                onClick={() => setOpen(pause)}
              >
                {pause.paused ? "Resume" : "Pause"}
              </Button>
            </div>
          )
        })}
      </Card>

      {open ? <PauseDialog key={open.key} pause={open} onClose={() => setOpen(null)} /> : null}
    </div>
  )
}

function PauseDialog({ pause, onClose }: { pause: PauseDto; onClose: () => void }) {
  const client = useOpsClient()
  const router = useRouter()
  const copy = PAUSE_COPY[pause.key]
  const name = copy.label.toLowerCase()
  const [reason, setReason] = useState("")
  const [message, setMessage] = useState(copy.message)
  const [remind, setRemind] = useState("4")
  const [error, setError] = useState<string | null>(null)
  const [saving, startSaving] = useTransition()

  function save() {
    setError(null)
    startSaving(async () => {
      try {
        await client.pauses.update(
          pause.paused
            ? { key: pause.key, paused: false }
            : { key: pause.key, paused: true, reason, message, remindInHours: remind === "none" ? null : Number(remind) },
        )
        toast.success(pause.paused ? `${copy.label}: running again` : `${copy.label}: paused`)
        onClose()
        router.refresh()
      } catch (e) {
        setError(messageOf(e))
      }
    })
  }

  return (
    <Dialog open onOpenChange={(next) => (next || saving ? undefined : onClose())}>
      <DialogContent>
        <form
          className="space-y-4"
          onSubmit={(event) => {
            event.preventDefault()
            save()
          }}
        >
          <DialogHeader>
            <DialogTitle>{pause.paused ? `Resume ${name}?` : `Pause ${name}?`}</DialogTitle>
            <DialogDescription>
              {pause.paused ? "This starts working again for everyone straight away." : `${copy.stops} ${copy.keepsGoing}`}
            </DialogDescription>
          </DialogHeader>

          {pause.paused ? null : (
            <>
              <div className="space-y-2">
                <Label htmlFor="pause-reason">Why? Only the team sees this</Label>
                <Textarea
                  id="pause-reason"
                  required
                  minLength={3}
                  maxLength={300}
                  rows={2}
                  value={reason}
                  onChange={(event) => setReason(event.target.value)}
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="pause-message">What people see when they try</Label>
                <Textarea
                  id="pause-message"
                  required
                  minLength={3}
                  maxLength={300}
                  rows={3}
                  value={message}
                  onChange={(event) => setMessage(event.target.value)}
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="pause-remind">Remind us it&apos;s paused</Label>
                <Select value={remind} onValueChange={setRemind}>
                  <SelectTrigger id="pause-remind" className="w-full">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {REMINDERS.map((r) => (
                      <SelectItem key={r.value} value={r.value}>
                        {r.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                <p className="text-xs text-muted-foreground">
                  The notice at the top of the console turns red. Nothing resumes by itself.
                </p>
              </div>
            </>
          )}

          {error ? (
            <p role="alert" className="text-sm text-destructive">
              {error}
            </p>
          ) : null}

          <DialogFooter>
            <Button type="button" variant="outline" disabled={saving} onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" variant={pause.paused ? "default" : "destructive"} disabled={saving}>
              {saving ? "Saving…" : pause.paused ? `Resume ${name}` : `Pause ${name}`}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
