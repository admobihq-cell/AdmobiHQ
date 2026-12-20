"use client"

import { useState } from "react"
import { useAuth } from "@clerk/nextjs"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { toast } from "sonner"
import Link from "next/link"
import {
  Activity,
  Bell,
  Building2,
  FileText,
  History,
  LifeBuoy,
  Megaphone,
  Scale,
  UserCircle,
  UserPlus,
  Wallet,
  type LucideIcon,
} from "lucide-react"

import {
  CUSTOMER_EXPORT_SECTIONS,
  CUSTOMER_EXPORT_SECTION_INFO,
  exportFileName,
  formatDateTime,
  type CustomerExportSection,
  type DataExportHistoryItem,
} from "@workspace/ops-contracts"
import { Button } from "@workspace/ui/components/button"
import { Card, CardContent } from "@workspace/ui/components/card"
import { Separator } from "@workspace/ui/components/separator"

import { SettingsToggleRow } from "@/components/settings/settings-toggle-row"
import { authedFetch } from "@/lib/campaigns-client"
import { webPublicUrl } from "@/lib/site-urls"
import { isVerificationCancelled, saveBlob, useVerifiedPrivacyRequest } from "@/lib/privacy-request"
import { useOrgPermissions } from "@/lib/use-org"

const SECTION_ICONS: Record<CustomerExportSection, LucideIcon> = {
  account: UserCircle,
  organization: Building2,
  team: UserPlus,
  campaigns: Megaphone,
  billing: Wallet,
  activity: Activity,
  support: LifeBuoy,
  notifications: Bell,
  processing: Scale,
}

export const DELETION_REQUEST_HREF =
  "/settings/support/new?category=privacy&subject=Data%20deletion%20request"

const HISTORY_QUERY_KEY = ["customer-data-export-history"]

export function DataPrivacyView() {
  const { can, isLoading } = useOrgPermissions()
  const { getToken } = useAuth()
  const queryClient = useQueryClient()
  const history = useQuery({
    queryKey: HISTORY_QUERY_KEY,
    queryFn: async (): Promise<DataExportHistoryItem[]> =>
      (await authedFetch(getToken, "/v1/customer/privacy/exports")).json(),
  })
  const privacyRequest = useVerifiedPrivacyRequest()
  // Clerk asks the user to confirm it's them (emailed code or password) before the download.
  const downloadPdf = useMutation({
    mutationFn: async (sections: CustomerExportSection[]) =>
      saveBlob(
        await privacyRequest(`/v1/customer/privacy/export?sections=${sections.join(",")}`),
        exportFileName("admobi data export", null, "pdf"),
      ),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: HISTORY_QUERY_KEY }),
    onError: (error) => {
      if (!isVerificationCancelled(error)) toast.error(error instanceof Error ? error.message : "Couldn't prepare your data.")
    },
  })
  const [selected, setSelected] = useState<Set<CustomerExportSection>>(() => new Set(CUSTOMER_EXPORT_SECTIONS))

  const allowed = (section: CustomerExportSection) => {
    const permission = CUSTOMER_EXPORT_SECTION_INFO[section].permission
    return !permission || (!isLoading && can(permission))
  }
  const chosen = CUSTOMER_EXPORT_SECTIONS.filter((s) => selected.has(s) && allowed(s))
  const allOn = CUSTOMER_EXPORT_SECTIONS.filter(allowed).every((s) => selected.has(s))

  function toggle(section: CustomerExportSection, on: boolean) {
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

      <section className="space-y-3">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h3 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
            Download your data
          </h3>
          <button
            type="button"
            className="text-xs font-medium text-primary hover:underline"
            onClick={() =>
              setSelected(allOn ? new Set() : new Set(CUSTOMER_EXPORT_SECTIONS.filter(allowed)))
            }
          >
            {allOn ? "Clear all" : "Select all"}
          </button>
        </div>
        <Card className="overflow-hidden p-0 shadow-none">
          <CardContent className="p-0">
            {CUSTOMER_EXPORT_SECTIONS.map((section, index) => {
              const info = CUSTOMER_EXPORT_SECTION_INFO[section]
              const permitted = allowed(section)
              return (
                <div key={section}>
                  {index > 0 ? <Separator /> : null}
                  <SettingsToggleRow
                    id={`export-${section}`}
                    icon={SECTION_ICONS[section]}
                    label={info.label}
                    description={
                      permitted ? info.description : "Your role can't see this — ask an admin for a copy."
                    }
                    checked={permitted && selected.has(section)}
                    disabled={!permitted}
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
            loading={downloadPdf.isPending}
            loadingText="Preparing PDF…"
            onClick={() => downloadPdf.mutate(chosen)}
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

      <DownloadHistory items={history.data} isLoading={history.isLoading} isError={history.isError} />

      <section className="space-y-3">
        <h3 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
          Correct or delete your data
        </h3>
        <Card className="shadow-none">
          <CardContent className="flex flex-col gap-4 text-sm">
            <p className="text-muted-foreground">
              You can fix your name and sign-in details in Profile &amp; sign-in, or delete your account
              there. Deleting your account removes your login, notifications and devices; campaigns
              and billing stay with your organization, and billing records are kept for 5 years as
              Kenyan tax law requires.
            </p>
            <div className="flex flex-wrap gap-2">
              <Button asChild variant="outline">
                <Link href="/settings/account">Profile &amp; sign-in</Link>
              </Button>
              <Button asChild variant="outline">
                <Link href={DELETION_REQUEST_HREF}>Request data deletion</Link>
              </Button>
            </div>
          </CardContent>
        </Card>
      </section>
    </div>
  )
}

/** The last 5 downloads of this account's data: when, by which account, and what was in it. */
function DownloadHistory({
  items,
  isLoading,
  isError,
}: {
  items: DataExportHistoryItem[] | undefined
  isLoading: boolean
  isError: boolean
}) {
  return (
    <section className="space-y-3">
      <h3 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">Download history</h3>
      <Card className="overflow-hidden p-0 shadow-none">
        <CardContent className="p-0">
          {isLoading || isError || !items?.length ? (
            <p className="flex items-center gap-4 px-4 py-3 text-sm text-muted-foreground">
              <span className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-secondary">
                <History className="size-4" aria-hidden />
              </span>
              {isLoading
                ? "Loading your downloads…"
                : isError
                  ? "Couldn't load your download history. Refresh to try again."
                  : "You haven't downloaded your data yet."}
            </p>
          ) : (
            <ul>
              {items.map((item, index) => (
                <li key={item.id}>
                  {index > 0 ? <Separator /> : null}
                  <div className="flex items-start gap-4 px-4 py-3">
                    <span className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-secondary">
                      <FileText className="size-4 text-primary" aria-hidden />
                    </span>
                    <div className="min-w-0 flex-1 space-y-0.5">
                      <div className="flex flex-wrap items-baseline justify-between gap-x-3">
                        <p className="text-sm font-medium">
                          <time dateTime={item.at}>{formatDateTime(item.at)}</time>
                        </p>
                        <p className="text-xs text-muted-foreground">
                          {item.sections.length
                            ? `${item.sections.length} section${item.sections.length === 1 ? "" : "s"}`
                            : "All sections"}
                        </p>
                      </div>
                      <p className="truncate text-xs text-muted-foreground" title={item.by ?? undefined}>
                        By {item.by ?? "you"}
                      </p>
                      {item.sections.length ? (
                        <p className="text-xs text-muted-foreground">{item.sections.join(" · ")}</p>
                      ) : null}
                    </div>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>
      <p className="text-xs text-muted-foreground">
        Only you can download your data. If you don&apos;t recognise a download, change your sign-in
        details and contact support straight away.
      </p>
    </section>
  )
}
