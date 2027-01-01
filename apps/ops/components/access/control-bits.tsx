"use client"

import { useId } from "react"
import { confirmMatches } from "@workspace/ops-contracts/account-control-ui"

import { Button } from "@workspace/ui/components/button"
import { Input } from "@workspace/ui/components/input"
import { Label } from "@workspace/ui/components/label"
import { Textarea } from "@workspace/ui/components/textarea"
import type { Control } from "@/components/access/use-control"

/** What went wrong, with "Check again" while nobody knows if it went through. */
export function ControlProblem({ control }: { control: Control }) {
  if (!control.problem) return null
  return (
    <div role="alert" className="flex flex-wrap items-center justify-between gap-2 rounded-lg border bg-muted/50 px-3 py-2.5 text-sm">
      <p className="min-w-0 flex-1 basis-48 [overflow-wrap:anywhere]">{control.problem}</p>
      {control.recheck ? (
        <Button type="button" size="sm" variant="outline" onClick={control.recheck}>
          Check again
        </Button>
      ) : null}
    </div>
  )
}

/** A text box that says underneath who reads it. */
export function WordsField({
  label,
  hint,
  value,
  onChange,
  maxLength,
  disabled,
}: {
  label: string
  hint?: string
  value: string
  onChange: (value: string) => void
  maxLength: number
  disabled?: boolean
}) {
  const id = useId()
  return (
    <div className="grid gap-1.5">
      <Label htmlFor={id}>{label}</Label>
      <Textarea id={id} rows={3} value={value} maxLength={maxLength} disabled={disabled} aria-describedby={hint ? `${id}-hint` : undefined} onChange={(e) => onChange(e.target.value)} />
      {hint ? (
        <p id={`${id}-hint`} className="text-xs text-muted-foreground">
          {hint}
        </p>
      ) : null}
    </div>
  )
}

/** Type the name to confirm. `userId` is accepted too while Clerk is down, and shown to copy. */
export function ConfirmField({ name, userId, value, onChange, disabled }: { name: string | null; userId?: string | null; value: string; onChange: (value: string) => void; disabled?: boolean }) {
  const id = useId()
  const wanted = name ?? userId ?? ""
  const wrong = value.trim() !== "" && !confirmMatches(value, wanted, userId) && value.trim().length >= wanted.length
  return (
    <div className="grid gap-1.5">
      <Label htmlFor={id} className="block leading-snug [overflow-wrap:anywhere]">
        Type <span className="select-all font-semibold">{wanted}</span> to confirm
      </Label>
      <Input id={id} value={value} maxLength={200} autoComplete="off" disabled={disabled} aria-invalid={wrong || undefined} aria-describedby={wrong ? `${id}-wrong` : undefined} onChange={(e) => onChange(e.target.value)} />
      {wrong ? (
        <p id={`${id}-wrong`} className="text-xs text-destructive">
          That isn&apos;t the same. Check the spelling.
        </p>
      ) : null}
    </div>
  )
}
