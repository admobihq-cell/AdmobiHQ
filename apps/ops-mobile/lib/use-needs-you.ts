import { useQueries } from "@tanstack/react-query"
import { formatKes, jobNeedsAttention, JOBS, type OpsPermission } from "@workspace/ops-contracts"
import type { IconName, Tone } from "@workspace/mobile-ui"

import { useCan, useOpsAccess, useOpsAuthReady, useOpsClient } from "@/lib/ops-client"
import { entityKeys, healthKey } from "@/lib/query-keys"
import { caseFrom } from "@/lib/respond"
import { sentence } from "@/lib/sentence"
import { financeKeys, unseenPaymentsKey } from "@/lib/use-finance"

export type NeedItem = { key: string; title: string; detail: string; at: string | null; href: string }

export type NeedGroup = {
  key: "sos" | "failed" | "jobs" | "campaigns" | "applications" | "cases" | "ready" | "payments" | "leads" | "fleet" | "drivers" | "waitlist" | "mediaKit"
  area: "Review" | "Respond" | "Money" | "System" | "New"
  icon: IconName
  tone: Tone
  /** The row on Overview. */
  title: string
  summary: string
  /** How many are waiting, which can be more than `items` holds. */
  count: number
  /** Good to know rather than waiting on someone: left out of the total and the bell. */
  info?: boolean
  items: NeedItem[]
  href: string
}

/** The waitlist and media kit have no status to clear, so only recent ones are listed, as on the web. */
const RECENT_DAYS = 21
const RECENT_PAGE = 25
const isRecent = (row: { created_at: string }) => Date.now() - new Date(row.created_at).getTime() < RECENT_DAYS * 86_400_000
/** "25+" when a whole page is recent and there are more behind it. */
const recentSummary = (recent: number, total: number) => `${recent}${recent === RECENT_PAGE && total > recent ? "+" : ""} in the last 3 weeks`

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`

/**
 * Everything waiting on this person, most urgent first. The bell, the tab badges, Overview and the
 * Needs you screen all read this, so their counts always agree. Nothing is asked for that the person
 * may not read, and keys start with each list's own key so acting on an item refreshes it here.
 * New enquiries come last and stay out of the total: the bell stops at "9+", so counting them would
 * hide an SOS behind a pile of sign-ups.
 */
export function useNeedsYou() {
  const client = useOpsClient()
  const ready = useOpsAuthReady()
  const can = useCan()
  const access = useOpsAccess()
  const on = (permission: OpsPermission) => ready && can([permission])

  const [sos, payouts, unseen, campaigns, applications, cases, health, leads, fleet, drivers, waitlist, mediaKit] = useQueries({
    queries: [
      {
        queryKey: ["safety", "waiting"],
        queryFn: () => client.safety.list({ status: "new", pageSize: 20 }),
        enabled: on("safety"),
        refetchInterval: 60_000,
      },
      { queryKey: financeKeys.payouts("all"), queryFn: () => client.finance.payouts("all"), enabled: on("finances"), staleTime: 60_000 },
      { queryKey: unseenPaymentsKey, queryFn: () => client.finance.unseenCount(), enabled: on("finances"), staleTime: 30_000 },
      {
        queryKey: ["campaigns", "waiting"],
        queryFn: () => client.campaigns.list({ status: "submitted", pageSize: 20, sort: "oldest" }),
        enabled: on("campaigns"),
        staleTime: 60_000,
      },
      {
        queryKey: ["driver-applications", "waiting"],
        queryFn: () => client.driverApplications.list({ status: "submitted", pageSize: 20 }),
        enabled: on("driver_applications"),
        staleTime: 60_000,
      },
      {
        queryKey: ["support", "waiting"],
        queryFn: () => client.support.list({ status: "open", pageSize: 20 }),
        enabled: on("support"),
        staleTime: 60_000,
      },
      { queryKey: healthKey, queryFn: () => client.health.get(), enabled: ready && can("admin"), staleTime: 5 * 60_000 },
      { queryKey: [...entityKeys.all("leads"), "waiting"], queryFn: () => client.leads.list({ status: "new", pageSize: 20 }), enabled: on("leads") },
      { queryKey: [...entityKeys.all("fleet"), "waiting"], queryFn: () => client.fleet.list({ status: "pending", pageSize: 20 }), enabled: on("fleet") },
      { queryKey: [...entityKeys.all("drivers"), "waiting"], queryFn: () => client.drivers.list({ status: "pending", pageSize: 20 }), enabled: on("drivers") },
      { queryKey: [...entityKeys.all("waitlist"), "waiting"], queryFn: () => client.waitlist.list({ pageSize: RECENT_PAGE }), enabled: on("waitlist") },
      { queryKey: [...entityKeys.all("mediaKit"), "waiting"], queryFn: () => client.mediaKit.list({ pageSize: RECENT_PAGE }), enabled: on("media_kit") },
    ],
  })

  const failed = payouts.data?.byStatus.find((s) => s.status === "failed")
  const pending = payouts.data?.byStatus.find((s) => s.status === "pending")
  const troubled = (health.data?.jobs ?? []).filter((job) => job.runs[0] && jobNeedsAttention(job.status))
  const newWaitlist = (waitlist.data?.items ?? []).filter(isRecent)
  const newMediaKit = (mediaKit.data?.items ?? []).filter(isRecent)

  const groups: NeedGroup[] = [
    {
      key: "sos",
      area: "Respond",
      icon: "alert-triangle",
      tone: "bad",
      title: "SOS",
      summary: `${sos.data?.total ?? 0} not acknowledged`,
      count: sos.data?.total ?? 0,
      href: "/respond",
      items: (sos.data?.items ?? []).map((i) => ({
        key: `sos-${i.id}`,
        title: `SOS from ${i.driver_name ?? "a driver"}`,
        detail: `${sentence(i.type)} · not acknowledged`,
        at: i.created_at,
        href: `/sos/${i.id}`,
      })),
    },
    {
      key: "failed",
      area: "Money",
      icon: "credit-card",
      tone: "bad",
      title: "Failed payouts",
      summary: `${failed?.count ?? 0} failed · ${formatKes(failed?.amountKes)}`,
      count: failed?.count ?? 0,
      href: "/finances?tab=payouts",
      items: (payouts.data?.rows ?? [])
        .filter((p) => p.status === "failed")
        .map((p) => ({
          key: `payout-${p.id}`,
          title: `Payout failed · ${p.driverName}`,
          detail: [formatKes(p.amountKes), p.failureReason].filter(Boolean).join(" · "),
          at: null,
          href: "/finances?tab=payouts",
        })),
    },
    {
      key: "jobs",
      area: "System",
      icon: "activity",
      tone: "bad",
      title: "Scheduled jobs",
      summary: `${plural(troubled.length, "job")} failed or late`,
      count: troubled.length,
      href: "/settings/health",
      items: troubled.map((job) => ({
        key: `job-${job.key}`,
        title: `${JOBS[job.key].label} ${job.status === "late" ? "is late" : "failed"}`,
        detail: job.status === "late" ? "It hasn't run when it should have." : (job.runs[0]!.error ?? "It never finished."),
        at: job.runs[0]!.started_at,
        href: "/settings/health",
      })),
    },
    {
      key: "cases",
      area: "Respond",
      icon: "message-circle",
      tone: "review",
      title: "Waiting for your reply",
      summary: plural(cases.data?.total ?? 0, "open case"),
      count: cases.data?.total ?? 0,
      href: "/respond",
      items: (cases.data?.items ?? []).map((c) => ({
        key: `case-${c.id}`,
        title: c.subject,
        detail: caseFrom(c),
        at: c.updated_at,
        href: `/support/${c.id}`,
      })),
    },
    {
      key: "campaigns",
      area: "Review",
      icon: "monitor",
      tone: "review",
      title: "Campaigns",
      summary: `${campaigns.data?.total ?? 0} waiting for review`,
      count: campaigns.data?.total ?? 0,
      href: "/campaigns",
      items: (campaigns.data?.items ?? []).map((c) => ({
        key: `campaign-${c.id}`,
        title: c.name,
        // An API without `funded_at` yet leaves the word out rather than calling a paid campaign unpaid.
        detail: ["Campaign", c.funded_at === undefined ? null : c.funded_at ? "funded" : "not funded"].filter(Boolean).join(" · "),
        at: c.submitted_at,
        href: `/campaigns/${c.id}`,
      })),
    },
    {
      key: "applications",
      area: "Review",
      icon: "clipboard",
      tone: "neutral",
      title: "Driver applications",
      summary: `${applications.data?.total ?? 0} waiting`,
      count: applications.data?.total ?? 0,
      href: "/driver-applications",
      items: (applications.data?.items ?? []).map((a) => ({
        key: `application-${a.id}`,
        title: a.full_name ?? "Unnamed driver",
        detail: ["Driver application", a.city].filter(Boolean).join(" · "),
        at: a.submitted_at,
        href: `/driver-applications/${a.id}`,
      })),
    },
    {
      key: "ready",
      area: "Money",
      icon: "arrow-up-right",
      tone: "money",
      title: "Payouts ready to send",
      summary: `${plural(pending?.count ?? 0, "driver")} · ${formatKes(pending?.amountKes)}`,
      count: pending?.count ?? 0,
      info: true,
      href: "/finances?tab=payouts",
      items: [],
    },
    {
      key: "payments",
      area: "Money",
      icon: "check",
      tone: "good",
      title: "New payments",
      summary: `${unseen.data?.count ?? 0} settled, not yet looked at`,
      count: unseen.data?.count ?? 0,
      info: true,
      href: "/finances?tab=ledger",
      items: [],
    },
    {
      key: "leads",
      area: "New",
      icon: "volume-2",
      tone: "neutral",
      title: "Campaign leads",
      summary: `${leads.data?.total ?? 0} new`,
      count: leads.data?.total ?? 0,
      info: true,
      href: "/leads",
      items: (leads.data?.items ?? []).map((l) => ({
        key: `lead-${l.id}`,
        title: l.company_name || l.contact_name,
        detail: ["Campaign lead", l.contact_name].join(" · "),
        at: l.created_at,
        href: `/leads/${l.id}`,
      })),
    },
    {
      key: "fleet",
      area: "New",
      icon: "truck",
      tone: "neutral",
      title: "Fleet partners",
      summary: `${fleet.data?.total ?? 0} new`,
      count: fleet.data?.total ?? 0,
      info: true,
      href: "/fleet",
      items: (fleet.data?.items ?? []).map((f) => ({
        key: `fleet-${f.id}`,
        title: f.company_name,
        detail: ["Fleet partner", f.primary_contact_name, sentence(f.city)].filter(Boolean).join(" · "),
        at: f.created_at,
        href: `/fleet/${f.id}`,
      })),
    },
    {
      key: "drivers",
      area: "New",
      icon: "users",
      tone: "neutral",
      title: "Driver sign-ups",
      summary: `${drivers.data?.total ?? 0} new`,
      count: drivers.data?.total ?? 0,
      info: true,
      href: "/drivers",
      items: (drivers.data?.items ?? []).map((d) => ({
        key: `driver-${d.id}`,
        title: d.name,
        detail: ["Driver sign-up", sentence(d.city)].filter(Boolean).join(" · "),
        at: d.created_at,
        href: `/drivers/${d.id}`,
      })),
    },
    {
      key: "waitlist",
      area: "New",
      icon: "mail",
      tone: "neutral",
      title: "Waitlist",
      summary: recentSummary(newWaitlist.length, waitlist.data?.total ?? 0),
      count: newWaitlist.length,
      info: true,
      href: "/waitlist",
      items: newWaitlist.map((w) => ({ key: `waitlist-${w.id}`, title: w.email, detail: "Joined the waitlist", at: w.created_at, href: `/waitlist/${w.id}` })),
    },
    {
      key: "mediaKit",
      area: "New",
      icon: "file",
      tone: "neutral",
      title: "Media kit requests",
      summary: recentSummary(newMediaKit.length, mediaKit.data?.total ?? 0),
      count: newMediaKit.length,
      info: true,
      href: "/media-kit",
      items: newMediaKit.map((m) => ({ key: `media-kit-${m.id}`, title: m.name, detail: ["Asked for the media kit", m.company].filter(Boolean).join(" · "), at: m.created_at, href: `/media-kit/${m.id}` })),
    },
  ]

  const queries = [sos, payouts, unseen, campaigns, applications, cases, health, leads, fleet, drivers, waitlist, mediaKit]
  const waiting = groups.filter((g) => g.count > 0)
  const count = (key: NeedGroup["key"]) => groups.find((g) => g.key === key)!.count
  return {
    groups: waiting,
    count,
    total: waiting.reduce((sum, g) => sum + (g.info ? 0 : g.count), 0),
    // Until the role is known nothing is asked, and that must not read as nothing waiting.
    // Disabled queries stay pending for good, so ask what's actually being fetched.
    loading: access.loading || queries.some((q) => q.isLoading),
    refreshing: queries.some((q) => q.isRefetching),
    error: access.error ?? queries.find((q) => q.error && !q.data)?.error ?? null,
    /** For saying how old these are when they can't be refreshed. */
    queries,
    stale: queries.some((q) => q.isError),
    refetch: () => {
      if (access.error) access.retry()
      queries.forEach((q) => {
        if (q.isEnabled) void q.refetch()
      })
    },
  }
}
