import { useScrollToTop } from "@react-navigation/native"
import { useMemo, useRef, useState } from "react"
import { useRouter } from "expo-router"
import { Pressable, type ScrollView, View } from "react-native"
import {
  Card,
  Chip,
  Divided,
  EDGE,
  EmptyState,
  IconButton,
  InfoRow,
  LoadError,
  Pill,
  ProgressBar,
  Screen,
  TabHeader,
  Text,
  TourTarget,
  toneColors,
  type,
  useUi,
  BlockableButton,
  useBlockedReason,
  SelectChip,
  ChipScroll,
} from "@workspace/mobile-ui"
import { campaignStage, formatCompact, formatKes, sumNullable, type CampaignDto, type ReportCampaignRowDto } from "@workspace/ops-contracts"
import { flightOf, shortDate } from "@workspace/ops-contracts/campaign-flight"
import { HEALTH_LABEL, HEALTH_TONE, percentOrDash } from "@workspace/ops-contracts/report-format"

import { OrgNotice } from "@/components/account-gate"
import { SkeletonCampaignCards } from "@/components/app/skeleton"
import { budgetOf, campaignMoment, campaignPill, campaignPlace, plainKes, sentBack, uiTone } from "@/lib/campaign-view"
import { useReportCampaigns } from "@/lib/use-analytics"
import { formatCampaignError, useCampaigns } from "@/lib/use-campaigns"
import { useOrgPermissions } from "@/lib/use-org"

/** Filters follow what an advertiser asks ("what's running?", "what's waiting on me?"), as on the web. */
const FILTERS: { label: string; match: (c: CampaignDto) => boolean }[] = [
  { label: "All", match: () => true },
  { label: "Live", match: (c) => c.flight_phase === "live" },
  { label: "In review", match: (c) => c.status === "submitted" },
  { label: "Needs you", match: sentBack },
  { label: "Scheduled", match: (c) => c.flight_phase === "scheduled" },
  { label: "Drafts", match: (c) => c.status === "draft" },
  { label: "Completed", match: (c) => c.flight_phase === "completed" },
]

/** What's paid for, what runs next and what it has all brought, as above the web's list. */
function CampaignFigures({ campaigns, impressions }: { campaigns: CampaignDto[]; /** Null without report access. */ impressions: string | null }) {
  const funded = campaigns.filter((c) => c.funded_at && c.budget_kes)
  const next = campaigns
    .filter((c) => campaignStage(c.status, c.flight_phase) === "scheduled" && c.starts_on)
    .sort((a, b) => a.starts_on!.localeCompare(b.starts_on!))[0]
  return (
    <Card flush>
      <Divided>
        <InfoRow
          label={funded.length ? `Budget committed to ${funded.length} campaign${funded.length === 1 ? "" : "s"}` : "Budget committed"}
          value={formatKes(funded.reduce((total, c) => total + Number(c.budget_kes), 0))}
        />
        <InfoRow label="Next flight" value={next ? `${shortDate(next.starts_on!)} · ${next.name}` : "Nothing scheduled"} />
        {impressions === null ? null : <InfoRow label="Est. impressions, all time" value={impressions} />}
      </Divided>
    </Card>
  )
}

function CampaignCard({
  campaign: c,
  report,
  showOwner,
  onPress,
}: {
  campaign: CampaignDto
  report: ReportCampaignRowDto | undefined
  showOwner: boolean
  onPress: () => void
}) {
  const ui = useUi()
  const pill = campaignPill(c)
  const budget = budgetOf(c)
  const flight = flightOf(c.starts_on, c.ends_on)
  const running = c.flight_phase === "live" && flight.kind === "running" ? flight : null
  const delivery = report && report.playsScheduled > 0 ? report : null
  const scheduled = campaignStage(c.status, c.flight_phase) === "scheduled"
  const acting = sentBack(c) || c.status === "draft"
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={[c.name, pill.label, campaignMoment(c), scheduled ? (c.funded_at ? "Funded" : "Not funded") : null].filter(Boolean).join(", ")}
      style={({ pressed }) => ({ opacity: pressed ? 0.85 : 1 })}
    >
      <Card style={{ gap: 12 }}>
        <View style={{ flexDirection: "row", alignItems: "flex-start", gap: 12 }}>
          <View style={{ flex: 1, gap: 3 }}>
            <Text style={{ fontSize: 17, lineHeight: 22, fontWeight: "700" }}>{c.name}</Text>
            <Text style={{ ...type.meta, color: ui.muted }}>{campaignPlace(c)}</Text>
            {showOwner && c.created_by_name ? (
              <Text style={{ ...type.meta, color: ui.muted }}>By {c.created_by_name}</Text>
            ) : null}
          </View>
          <Pill {...pill} />
        </View>
        {sentBack(c) && c.review_reason ? (
          <Text style={{ ...type.label, fontWeight: "400", color: ui.onBadSoft }} numberOfLines={2}>
            {c.review_reason}
          </Text>
        ) : null}
        <View style={{ gap: 8 }}>
          {running ? <ProgressBar fraction={running.fraction} /> : null}
          <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 12 }}>
            <Text
              style={{
                ...(acting ? type.label : type.meta),
                flexShrink: 1,
                color: sentBack(c) ? toneColors(ui, "bad").fg : acting ? ui.text : ui.muted,
              }}
            >
              {campaignMoment(c)}
            </Text>
            {budget === null ? null : (
              <Text style={{ ...type.amount, fontSize: 15, flexShrink: 0 }}>KES {plainKes(budget)}</Text>
            )}
          </View>
          {scheduled ? (
            <View style={{ flexDirection: "row" }}>
              <Pill label={c.funded_at ? "Funded" : "Not funded"} tone={c.funded_at ? "good" : "review"} />
            </View>
          ) : null}
          {delivery ? (
            <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
              <Text style={{ ...type.meta, color: ui.muted }}>Delivered {percentOrDash(delivery.deliveryRate)}</Text>
              {c.flight_phase === "live" && delivery.health.level !== "on_track" ? (
                <Pill label={HEALTH_LABEL[delivery.health.level]} tone={uiTone(HEALTH_TONE[delivery.health.level])} />
              ) : null}
            </View>
          ) : null}
        </View>
      </Card>
    </Pressable>
  )
}

export default function CampaignsScreen() {
  const router = useRouter()
  const scrollRef = useRef<ScrollView>(null)
  useScrollToTop(scrollRef)
  const { org, can } = useOrgPermissions()
  const [filter, setFilter] = useState("All")

  const query = useCampaigns()
  const canReport = can("reports:read")
  const canCreate = can("campaigns:write")
  const blocked = useBlockedReason() !== null
  const reportQuery = useReportCampaigns({ range: "all" }, {}, { enabled: canReport })
  const reports = useMemo(() => new Map((reportQuery.data?.items ?? []).map((r) => [r.id, r])), [reportQuery.data])

  const campaigns = query.data ?? []
  const active = FILTERS.find((f) => f.label === filter) ?? FILTERS[0]!
  const visible = campaigns.filter(active.match)
  const statuses = FILTERS.filter((f) => f.label === "All" || f.label === filter || campaigns.some(f.match))
  const needsYou = campaigns.filter(sentBack).length
  const estimate = sumNullable((reportQuery.data?.items ?? []).map((r) => r.impressions.likely))
  const impressions = reportQuery.data
    ? estimate === null
      ? "No estimate yet"
      : formatCompact(estimate)
    : reportQuery.isError
      ? "Didn't load"
      : "Loading"
  const newCampaign = () => router.push("/campaigns/new")

  return (
    <View style={{ flex: 1 }}>
      <Screen
        scrollRef={scrollRef}
        refreshing={query.isRefetching}
        onRefresh={() => {
          void query.refetch()
          if (canReport) void reportQuery.refetch()
        }}
        header={
          <TabHeader title="Campaigns">
            {can("media:read") ? <IconButton icon="image" label="Media library" onPress={() => router.push("/media")} /> : null}
            <IconButton icon="map" label="See campaigns on the map" onPress={() => router.push("/map")} />
            <IconButton icon="calendar" label="Calendar" onPress={() => router.push("/calendar")} />
          </TabHeader>
        }
      >
        <OrgNotice />
        {campaigns.length > 0 ? <CampaignFigures campaigns={campaigns} impressions={canReport ? impressions : null} /> : null}
        {campaigns.length > 0 ? (
          <TourTarget id="campaigns-filters">
            <ChipScroll>
              <SelectChip
                title="Status"
                showTitle
                options={statuses.map((f) => ({ value: f.label, label: `${f.label} (${campaigns.filter(f.match).length})` }))}
                value={filter}
                onChange={setFilter}
                usual="All"
              />
              {/* Waiting on them, so it stays in view and not only in the list. */}
              {needsYou > 0 && filter !== "Needs you" ? (
                <Chip label={`Needs you (${needsYou})`} tone="bad" onPress={() => setFilter("Needs you")} />
              ) : null}
            </ChipScroll>
          </TourTarget>
        ) : null}

        {query.error ? <LoadError message={formatCampaignError(query.error)} onRetry={() => void query.refetch()} saved={Boolean(query.data)} /> : null}

        {query.isPending ? (
          <SkeletonCampaignCards count={4} />
        ) : query.isError && !query.data ? null : visible.length === 0 ? (
          <TourTarget id="campaigns-list">
            <Card>
              {campaigns.length === 0 ? (
                <EmptyState
                  icon="volume-2"
                  title="No campaigns yet"
                  detail="Tell us what you're promoting, add your artwork and set a budget. Our team reviews it before it runs."
                  action={canCreate && !blocked ? { label: "New campaign", onPress: newCampaign } : undefined}
                />
              ) : (
                <EmptyState icon="filter" title={`Nothing under ${filter}`} action={{ label: "Show all", onPress: () => setFilter("All") }} />
              )}
            </Card>
          </TourTarget>
        ) : (
          visible.map((c, i) => {
            const card = (
              <CampaignCard
                key={c.id}
                campaign={c}
                report={reports.get(c.id)}
                showOwner={(org?.memberCount ?? 1) > 1}
                onPress={() => router.push(`/campaigns/${c.id}`)}
              />
            )
            return i === 0 ? (
              <TourTarget key={c.id} id="campaigns-list">
                {card}
              </TourTarget>
            ) : (
              card
            )
          })
        )}
        {/* Room for the button that floats over the end of the list. */}
        <View style={{ height: 56 }} />
      </Screen>

      {canCreate && campaigns.length > 0 ? (
        <BlockableButton
          label="New campaign"
          icon="plus"
          onPress={newCampaign}
          style={{
            position: "absolute",
            right: EDGE,
            bottom: 20,
            shadowColor: "#1C1A17",
            shadowOpacity: 0.22,
            shadowRadius: 12,
            shadowOffset: { width: 0, height: 4 },
            elevation: 5,
          }}
        />
      ) : null}
    </View>
  )
}
