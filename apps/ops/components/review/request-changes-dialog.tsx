"use client"

import { useState } from "react"
import { Loader2 } from "lucide-react"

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
import { Label } from "@workspace/ui/components/label"
import { Textarea } from "@workspace/ui/components/textarea"

/** Ask why before sending one campaign back. The reason reaches the advertiser verbatim. */
export function RequestChangesDialog({
  open,
  onOpenChange,
  campaignName,
  onConfirm,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  campaignName: string
  /** Resolves when the decision landed; rejects to keep the dialog open. */
  onConfirm: (reason: string) => Promise<void>
}) {
  const [reason, setReason] = useState("")
  const [busy, setBusy] = useState(false)

  const close = () => {
    setReason("")
    onOpenChange(false)
  }

  const confirm = async () => {
    setBusy(true)
    try {
      await onConfirm(reason.trim())
      close()
    } catch {
      // The caller already toasted the error; leave the reason in place to retry.
    } finally {
      setBusy(false)
    }
  }

  return (
    <AlertDialog open={open} onOpenChange={(next) => !next && !busy && close()}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Request changes to {campaignName}?</AlertDialogTitle>
          <AlertDialogDescription>
            The advertiser sees this text exactly as written, in the app and by email.
          </AlertDialogDescription>
        </AlertDialogHeader>
        <div className="grid gap-2">
          <Label htmlFor="request-changes-reason">What needs to change before this can be approved?</Label>
          <Textarea
            id="request-changes-reason"
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            maxLength={2000}
            rows={4}
            autoFocus
          />
        </div>
        <AlertDialogFooter>
          <AlertDialogCancel disabled={busy}>Cancel</AlertDialogCancel>
          <AlertDialogAction
            disabled={busy || !reason.trim()}
            onClick={(e) => {
              e.preventDefault()
              void confirm()
            }}
          >
            {busy ? <Loader2 className="animate-spin" data-icon="inline-start" /> : null}
            Request changes
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )
}
