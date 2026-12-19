"use client"

import { useMemo } from "react"
import { useQuery } from "@tanstack/react-query"
import { useAuth } from "@clerk/nextjs"
import Link from "next/link"
import { ChevronRight, Inbox, Plus } from "lucide-react"

import { formatDate, formatRelativeTime } from "@workspace/ops-contracts/format"
import { Button } from "@workspace/ui/components/button"
import { Card, CardContent } from "@workspace/ui/components/card"
import { Separator } from "@workspace/ui/components/separator"

import { DELETION_REQUEST_HREF } from "@/components/settings/data-privacy-view"
import { IdentityPanel } from "@/components/settings/identity-panel"
import { SETTINGS_SURFACE, SettingsCard } from "@/components/settings/settings-card"
import { CaseListSkeleton } from "@/components/skeletons/case-list-skeleton"
import { SupportStatusBadge } from "@/components/support-status-badge"
import { useCustomerSession } from "@/lib/auth/customer-session"
import {
  getStoredIdentity,
  listMySupportCases,
  listMySupportCasesForAccount,
  type SupportCase,
} from "@/lib/support-client"
import { CategoryIcon, getCategoryLabel } from "@/lib/support-categories"

const SETTLED_STATUSES = new Set(["resolved", "closed"])

function CaseRow({ item }: { item: SupportCase }) {
  return (
    <Link
      href={`/settings/support/${item.id}`}
      className="flex items-center gap-4 px-5 py-4 text-sm transition-colors hover:bg-accent"
    >
      <div className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-primary/10">
        <CategoryIcon value={item.category} className="size-4 text-primary" />
      </div>
      <div className="min-w-0 flex-1">
        <p className="truncate font-medium">{item.subject}</p>
        <p className="truncate text-xs text-muted-foreground">
          {getCategoryLabel(item.category)} · #{item.id} · Opened {formatDate(item.created_at)}
        </p>
      </div>
      <div className="flex shrink-0 flex-col items-end gap-1">
        <SupportStatusBadge status={item.status} />
        <span className="text-xs text-muted-foreground">
          {formatRelativeTime(item.updated_at)}
        </span>
      </div>
      <ChevronRight className="size-4 shrink-0 text-muted-foreground" aria-hidden />
    </Link>
  )
}

function CaseGroup({
  title,
  hint,
  cases,
}: {
  title: string
  hint?: string
  cases: SupportCase[]
}) {
  return (
    <section className="space-y-3">
      <div className="flex items-baseline gap-2">
        <h2 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
          {title}
        </h2>
        <span className="text-xs tabular-nums text-muted-foreground">{cases.length}</span>
        {hint ? <span className="text-xs text-muted-foreground">· {hint}</span> : null}
      </div>
      <Card className={`rounded-lg py-0 ${SETTINGS_SURFACE}`}>
        <CardContent className="p-0">
          {cases.map((item, index) => (
            <div key={item.id}>
              {index > 0 ? <Separator /> : null}
              <CaseRow item={item} />
            </div>
          ))}
        </CardContent>
      </Card>
    </section>
  )
}

export function SupportClient() {
  const session = useCustomerSession()
  const { getToken } = useAuth()

  // getStoredIdentity() guards its own localStorage access, so it's safe to
  // call during render — memoized on session status so its result stays
  // referentially stable across re-renders.
  const hasIdentity = useMemo(
    () => session.status === "anonymous" && Boolean(getStoredIdentity()),
    [session.status],
  )
  const isAuthenticated = session.status === "authenticated"

  const casesQuery = useQuery({
    queryKey: isAuthenticated ? ["customer-support-cases", "account"] : ["customer-support-cases"],
    queryFn: async () => {
      if (isAuthenticated) {
        const token = await getToken()
        return token ? listMySupportCasesForAccount(token) : []
      }
      return listMySupportCases()
    },
    enabled: hasIdentity || isAuthenticated,
  })
  const cases = useMemo(() => casesQuery.data ?? [], [casesQuery.data])
  // Keep showing the skeleton while the session is still resolving (before
  // hasIdentity/isAuthenticated can even be known) so a first-time-this-tab
  // visitor doesn't flash the "no requests yet" empty state before the
  // query has a chance to run.
  const loadingCases =
    session.status === "loading" || ((hasIdentity || isAuthenticated) && casesQuery.isLoading)

  // Newest activity first, and anything still in flight above anything settled
  // — the request you're waiting on is the one you came here for.
  const { active, settled } = useMemo(() => {
    const byRecency = [...cases].sort((a, b) => b.updated_at.localeCompare(a.updated_at))
    return {
      active: byRecency.filter((c) => !SETTLED_STATUSES.has(c.status)),
      settled: byRecency.filter((c) => SETTLED_STATUSES.has(c.status)),
    }
  }, [cases])

  return (
    <div className="relative flex flex-1 flex-col gap-6 pb-20">
      <IdentityPanel
        title={<h1>Help &amp; contact</h1>}
        subtitle="Billing, campaigns or anything else. We usually reply within one business day."
        action={
          <Button asChild>
            <Link href="/settings/support/new">
              <Plus data-icon="inline-start" />
              New request
            </Link>
          </Button>
        }
      />

      <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_20rem] xl:items-start">
      {loadingCases ? (
        <CaseListSkeleton rows={3} />
      ) : cases.length === 0 ? (
        <div className={`flex flex-col items-center justify-center gap-2 rounded-lg bg-card px-6 py-16 text-center ${SETTINGS_SURFACE}`}>
          <Inbox className="size-5 text-muted-foreground" aria-hidden />
          <p className="text-sm font-medium">No requests yet</p>
          <p className="max-w-sm text-xs text-muted-foreground">
            Send a request and the team&apos;s replies will show up here on this device.
          </p>
          <Button asChild variant="outline" className="mt-2">
            <Link href="/settings/support/new">
              <Plus data-icon="inline-start" />
              New request
            </Link>
          </Button>
        </div>
      ) : (
        <div className="flex flex-col gap-8">
          {active.length > 0 ? <CaseGroup title="Open" cases={active} /> : null}
          {settled.length > 0 ? (
            <CaseGroup title="Closed" hint="Replying reopens a request" cases={settled} />
          ) : null}
        </div>
      )}

      <SettingsCard
        title="Your data"
        description="Download a copy of what we hold about you, or ask us to delete it. We'll confirm by email once it's done."
        bodyClassName="flex flex-col gap-2"
      >
        <Button asChild variant="outline">
          <Link href="/settings/data">Download your data</Link>
        </Button>
        <Button asChild variant="outline">
          <Link href={DELETION_REQUEST_HREF}>Request data deletion</Link>
        </Button>
      </SettingsCard>
      </div>
    </div>
  )
}
