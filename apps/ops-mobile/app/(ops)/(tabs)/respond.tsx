import { useQuery } from "@tanstack/react-query"
import {
  Card,
  Chip,
  Divided,
  EmptyState,
  GAP,
  IconTile,
  LoadError,
  Notice,
  Pill,
  Row,
  SavedNote,
  Screen,
  SkeletonRows,
  Text,
  TourTarget,
  type as typeScale,
  useServiceState,
  useUi,
} from "@workspace/mobile-ui"
import { useRouter } from "expo-router"
import { useState } from "react"
import { View } from "react-native"

import { SectionLabel } from "@/components/app/section-label"
import { AckClock } from "@/components/safety/ack-clock"
import { formatOpsError } from "@/lib/format-error"
import { API_URL, useCan, useOpsClient } from "@/lib/ops-client"
import { usePageHeader } from "@/lib/page-header"
import { sentence } from "@/lib/sentence"
import { ackFirst, ago, caseFrom, caseLook, escalatedAt, incidentLook, isLive, needsAck } from "@/lib/respond"

/** Drivers' SOS reports, then support cases. Someone who handles only one of them sees only that one. */
export default function RespondScreen() {
  const can = useCan()
  const safety = can(["safety"])
  const support = can(["support"])
  usePageHeader(safety ? (support ? "Respond" : "SOS") : "Support")

  const client = useOpsClient()
  const [showing, setShowing] = useState<"open" | "resolved">("open")
  const incidents = useQuery({
    queryKey: ["safety", "list", "respond"],
    queryFn: () => client.safety.list({ pageSize: 50 }),
    enabled: safety,
    // Poll hard while someone may be waiting for help, and back off when it's quiet.
    refetchInterval: (query) =>
      query.state.data?.items.some((i) => i.status === "new" || i.status === "acknowledged") ? 15_000 : 60_000,
  })
  const waiting = useQuery({
    queryKey: ["support", "list", "respond", "open"],
    queryFn: () => client.support.list({ status: "open", pageSize: 30 }),
    enabled: support,
  })
  const answered = useQuery({
    queryKey: ["support", "list", "respond", "pending"],
    queryFn: () => client.support.list({ status: "pending", pageSize: 30 }),
    enabled: support,
  })
  const resolved = useQuery({
    queryKey: ["support", "list", "respond", "resolved"],
    queryFn: () => client.support.list({ status: "resolved", pageSize: 30 }),
    enabled: support && showing === "resolved",
  })

  const out = useServiceState() !== "up"
  const queries = [incidents, waiting, answered, resolved]
  return (
    <Screen
      refreshing={queries.some((q) => q.isRefetching)}
      onRefresh={() => {
        if (safety) void incidents.refetch()
        if (support) void Promise.all([waiting.refetch(), answered.refetch(), showing === "resolved" ? resolved.refetch() : null])
      }}
    >
      {safety ? (
        <TourTarget id="respond-sos" style={{ gap: GAP }}>
          <Incidents query={incidents} />
        </TourTarget>
      ) : null}
      {support ? (
        <Cases
          // Two of the same message would be one too many.
          quiet={safety && out && !incidents.data}
          queries={showing === "open" ? [waiting, answered] : [resolved]}
          openCount={(waiting.data?.total ?? 0) + (answered.data?.total ?? 0)}
          showing={showing}
          onShow={setShowing}
        />
      ) : null}
    </Screen>
  )
}

type ListQuery<T> = { data?: { items: T[] }; dataUpdatedAt: number; error: unknown; isPending: boolean; refetch: () => unknown }
type Client = ReturnType<typeof useOpsClient>
type Incident = Awaited<ReturnType<Client["safety"]["list"]>>["items"][number]
type Case = Awaited<ReturnType<Client["support"]["list"]>>["items"][number]

function Incidents({ query }: { query: ListQuery<Incident> }) {
  const router = useRouter()
  const all = ackFirst(query.data?.items ?? [])
  const live = all.filter(isLive)
  const unseen = live.filter(needsAck)
  // Said as soon as the API is out, not once the retries have run their course: someone may be waiting for help.
  const out = useServiceState() !== "up"
  const failing = out || Boolean(query.error)
  const old = Boolean(query.data) && failing
  return (
    <>
      {unseen.length > 0 ? (
        <Notice
          icon="alert-triangle"
          title={`${unseen.length} ${unseen.length === 1 ? "incident" : "incidents"} not acknowledged`}
          detail="Acknowledge it, then call the driver."
          onPress={() => router.push(`/(ops)/sos/${unseen[0]!.id}`)}
        />
      ) : null}
      <SectionLabel title="SOS" detail={live.length > 0 && !old ? "Refreshes every 15 seconds" : undefined} />
      {old ? (
        <>
          <LoadError saved message="We couldn't refresh SOS reports." note="New SOS reports won't show here." onRetry={() => void query.refetch()} />
          <SavedNote queries={[{ data: query.data, isError: true, dataUpdatedAt: query.dataUpdatedAt }]} />
        </>
      ) : null}
      {failing && !query.data ? (
        <>
          <LoadError message={query.error ? formatOpsError(query.error, API_URL) : ""} note="SOS reports didn't load, so someone may be waiting." onRetry={() => void query.refetch()} />
          <Card flush>
            <Row icon="phone" title="Log an SOS" detail="For a driver who phones" onPress={() => router.push("/(ops)/sos/new")} />
          </Card>
        </>
      ) : (
        <Card flush>
          {query.isPending ? (
            <SkeletonRows count={2} end="time" />
          ) : (
            <Divided inset={62}>
              {live.map((incident) => {
                const look = incidentLook(incident)
                const waiting = needsAck(incident)
                const escalated = escalatedAt(incident)
                const title = `${incident.driver_name ?? "Unnamed driver"} · ${sentence(incident.type)}`
                return (
                  <Row
                    key={incident.id}
                    tile={<IconTile icon="alert-triangle" tone={waiting ? "bad" : "neutral"} />}
                    title={title}
                    detail={
                      <>
                        {waiting ? <AckClock incident={incident} /> : look.label}
                        {escalated ? ` · ${escalated}` : ""}
                      </>
                    }
                    // Without the running seconds, which a screen reader would read out again and again.
                    accessibilityLabel={[title, look.label, escalated, ago(incident.created_at)].filter(Boolean).join(", ")}
                    detailTone={look.tone}
                    trailing={<Time iso={incident.created_at} />}
                    onPress={() => router.push(`/(ops)/sos/${incident.id}`)}
                  />
                )
              })}
              {live.length === 0 && !old ? <Row icon="check" tone="good" title="Nobody needs help right now" detail="New reports show up here straight away." /> : null}
              <Row icon="phone" title="Log an SOS" detail="For a driver who phones" onPress={() => router.push("/(ops)/sos/new")} />
              <Row icon="clock" title="All incidents" detail="Search and past reports" onPress={() => router.push("/(ops)/sos")} />
            </Divided>
          )}
        </Card>
      )}
    </>
  )
}

function Cases({
  quiet,
  queries,
  openCount,
  showing,
  onShow,
}: {
  quiet: boolean
  queries: ListQuery<Case>[]
  openCount: number
  showing: "open" | "resolved"
  onShow: (next: "open" | "resolved") => void
}) {
  const router = useRouter()
  const failed = queries.find((q) => q.error && !q.data)
  const items = queries.flatMap((q) => q.data?.items ?? [])
  return (
    <>
      <TourTarget id="respond-support">
        <SectionLabel title="Support">
          <Chip label={openCount > 0 ? `Open · ${openCount}` : "Open"} selected={showing === "open"} onPress={() => onShow("open")} />
          <Chip label="Resolved" selected={showing === "resolved"} onPress={() => onShow("resolved")} />
        </SectionLabel>
      </TourTarget>
      {quiet && items.length === 0 ? null : failed ? (
        <LoadError message={formatOpsError(failed.error, API_URL)} onRetry={() => queries.forEach((q) => void q.refetch())} />
      ) : (
        <Card flush>
          {queries.some((q) => q.isPending) ? (
            <SkeletonRows count={4} end="time" />
          ) : (
            <Divided inset={62}>
              {items.map((item) => {
                const look = caseLook(item.status)
                return (
                  <Row
                    key={item.id}
                    icon="message-circle"
                    tone={item.status === "open" ? "bad" : "neutral"}
                    title={item.subject}
                    detail={caseFrom(item)}
                    trailing={
                      <View style={{ alignItems: "flex-end", gap: 4 }}>
                        <Time iso={item.updated_at} />
                        {item.priority === "urgent" ? <Pill label="Urgent" tone="bad" /> : <Pill label={look.label} tone={look.tone} />}
                      </View>
                    }
                    accessibilityLabel={`${item.subject}, ${caseFrom(item)}, ${look.label}`}
                    onPress={() => router.push(`/(ops)/support/${item.id}`)}
                  />
                )
              })}
              {items.length === 0 ? (
                <EmptyState
                  icon="check"
                  title={showing === "open" ? "No open cases" : "No resolved cases"}
                  detail={showing === "open" ? "Questions from advertisers and drivers show up here." : undefined}
                />
              ) : null}
              <Row icon="search" title="All cases" detail="Search and filter every case" onPress={() => router.push("/(ops)/support")} />
            </Divided>
          )}
        </Card>
      )}
    </>
  )
}

function Time({ iso }: { iso: string }) {
  const ui = useUi()
  return <Text style={{ ...typeScale.meta, color: ui.muted }}>{ago(iso)}</Text>
}
