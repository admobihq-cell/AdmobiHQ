"use client"

import { useState } from "react"
import Link from "next/link"
import { useAuth } from "@clerk/nextjs"
import { useMutation } from "@tanstack/react-query"
import {
  Bell,
  FileText,
  Folder,
  IdCard,
  LifeBuoy,
  Scale,
  Siren,
  UserCircle,
  Wallet,
  type LucideIcon,
} from "lucide-react"
import { toast } from "sonner"

import {
  DRIVER_EXPORT_SECTIONS,
  DRIVER_EXPORT_SECTION_INFO,
  exportFileName,
  type DriverExportSection,
} from "@workspace/ops-contracts"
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
import { Card, CardContent } from "@workspace/ui/components/card"
import { Input } from "@workspace/ui/components/input"
import { Label } from "@workspace/ui/components/label"
import { Separator } from "@workspace/ui/components/separator"

import { SettingsToggleRow } from "@/components/settings/settings-toggle-row"
import { isVerificationCancelled, saveBlob, useVerifiedPrivacyRequest } from "@/lib/privacy-request"
import { webPublicUrl } from "@/lib/site-urls"

const SECTION_ICONS: Record<DriverExportSection, LucideIcon> = {
  account: UserCircle,
  application: IdCard,
  documents: Folder,
  payouts: Wallet,
  safety: Siren,
  support: LifeBuoy,
  notifications: Bell,
  processing: Scale,
}

const DELETION_REQUEST_HREF = "/settings/support?category=privacy&subject=Data%20deletion%20request"

export function DataPrivacyView() {
  const { isSignedIn } = useAuth()
  const privacyRequest = useVerifiedPrivacyRequest()
  const [confirmText, setConfirmText] = useState("")
  const [selected, setSelected] = useState<Set<DriverExportSection>>(() => new Set(DRIVER_EXPORT_SECTIONS))
  const [deleteOpen, setDeleteOpen] = useState(false)

  const chosen = DRIVER_EXPORT_SECTIONS.filter((s) => selected.has(s))
  const allOn = chosen.length === DRIVER_EXPORT_SECTIONS.length

  const download = useMutation({
    mutationFn: async () =>
      saveBlob(
        await privacyRequest(`/v1/driver/privacy/export?sections=${chosen.join(",")}`),
        exportFileName("admobi data export", null, "pdf"),
      ),
    onError: (error) => {
      if (!isVerificationCancelled(error)) toast.error(error instanceof Error ? error.message : "Couldn't prepare your data.")
    },
  })

  const deleteAccount = useMutation({
    mutationFn: () => privacyRequest("/v1/driver/privacy/account", { method: "DELETE" }),
    onError: (error) => {
      if (!isVerificationCancelled(error)) toast.error(error instanceof Error ? error.message : "Could not delete your account.")
    },
    // A hard navigation: the Clerk client still holds a session for a user
    // that no longer exists, and a full reload is what clears it.
    onSuccess: () => window.location.assign("/auth/login"),
  })

  function toggle(section: DriverExportSection, on: boolean) {
    setSelected((prev) => {
      const next = new Set(prev)
      if (on) next.add(section)
      else next.delete(section)
      return next
    })
  }

  return (
    <div className="flex flex-1 flex-col gap-8">
      <div className="space-y-2">
        <h2 className="text-lg font-semibold tracking-tight">Your data</h2>
        <p className="max-w-2xl text-sm text-muted-foreground">
          Download a copy of the personal data Admobi holds about you, choose what goes in it, and
          see how we use it. Your rights under the Kenya Data Protection Act are set out in our{" "}
          <a
            href={`${webPublicUrl()}/privacy`}
            target="_blank"
            rel="noreferrer"
            className="font-medium text-foreground underline underline-offset-4"
          >
            privacy policy
          </a>
          .
        </p>
      </div>

      {!isSignedIn ? (
        <p className="text-sm text-muted-foreground">Sign in to download or delete your data.</p>
      ) : (
        <>
          <section className="space-y-3">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <h3 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                Download your data
              </h3>
              <button
                type="button"
                className="text-xs font-medium text-primary hover:underline"
                onClick={() => setSelected(allOn ? new Set() : new Set(DRIVER_EXPORT_SECTIONS))}
              >
                {allOn ? "Clear all" : "Select all"}
              </button>
            </div>
            <Card className="overflow-hidden p-0 shadow-none">
              <CardContent className="p-0">
                {DRIVER_EXPORT_SECTIONS.map((section, index) => {
                  const info = DRIVER_EXPORT_SECTION_INFO[section]
                  return (
                    <div key={section}>
                      {index > 0 ? <Separator /> : null}
                      <SettingsToggleRow
                        id={`export-${section}`}
                        icon={SECTION_ICONS[section]}
                        label={info.label}
                        description={info.description}
                        checked={selected.has(section)}
                        onCheckedChange={(on) => toggle(section, on)}
                      />
                    </div>
                  )
                })}
              </CardContent>
            </Card>
            <div className="flex flex-wrap items-center gap-3 pt-1">
              <Button
                disabled={chosen.length === 0}
                loading={download.isPending}
                loadingText="Preparing PDF…"
                onClick={() => download.mutate()}
              >
                <FileText data-icon="inline-start" />
                Download PDF
              </Button>
              <p className="text-xs text-muted-foreground">
                {chosen.length === 0
                  ? "Pick at least one section."
                  : `${chosen.length} section${chosen.length === 1 ? "" : "s"} · contains personal information, keep it safe.`}
              </p>
            </div>
          </section>

          <section className="space-y-3">
            <h3 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
              Delete your data
            </h3>
            <Card className="shadow-none">
              <CardContent className="flex flex-col gap-4 text-sm">
                <p className="text-muted-foreground">
                  Deleting your account removes your documents, ID number, payout details,
                  notifications and support requests, then your login. Payout records are kept for
                  5 years as tax records, and safety incidents are kept for insurance and legal
                  claims until their scheduled deletion. Not ready to delete everything? Ask us
                  instead.
                </p>
                <div className="flex flex-wrap gap-2">
                  <Button asChild variant="outline">
                    <Link href={DELETION_REQUEST_HREF}>Request data deletion</Link>
                  </Button>
                  <Button
                    variant="destructive"
                    loading={deleteAccount.isPending}
                    loadingText="Deleting…"
                    onClick={() => {
                      deleteAccount.reset()
                      setConfirmText("")
                      setDeleteOpen(true)
                    }}
                  >
                    Delete account
                  </Button>
                </div>
              </CardContent>
            </Card>
          </section>
        </>
      )}

      <AlertDialog open={deleteOpen} onOpenChange={setDeleteOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete your driver account?</AlertDialogTitle>
            <AlertDialogDescription>
              Your documents, ID number, payout details and login are deleted for good. You&apos;ll
              need to apply again to drive with Admobi. Download your data first if you want a copy.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <div className="space-y-1.5">
            <Label htmlFor="confirm-delete">
              Type <span className="font-mono font-semibold">DELETE</span> to confirm
            </Label>
            <Input
              id="confirm-delete"
              value={confirmText}
              onChange={(event) => setConfirmText(event.target.value)}
              autoComplete="off"
              autoCapitalize="characters"
              spellCheck={false}
            />
          </div>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              variant="destructive"
              disabled={confirmText.trim() !== "DELETE"}
              onClick={() => {
                // Closes first: Clerk's verify dialog can't take focus inside an open modal.
                deleteAccount.mutate()
              }}
            >
              Delete account
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  )
}
