import { useState } from "react"
import { useLocalSearchParams, useRouter } from "expo-router"
import { Alert, View } from "react-native"
import {
  Button,
  Card,
  Divided,
  EmptyState,
  IconButton,
  InfoRow,
  Journey,
  LoadError,
  Notice,
  Pill,
  ProgressBar,
  Row,
  Screen,
  Sheet,
  StackHeader,
  Text,
  type,
  useUi,
  BlockableButton,
  useBlockedReason,
} from "@workspace/mobile-ui"
import {
  canWithdrawCampaign,
  bookingRows,
  describeCampaignObjectives,
  dueNowKes,
  exportFileName,
  formatKes,
  nairobiDay,
  type CampaignDto,
  type CampaignFormat,
} from "@workspace/ops-contracts"
import { flightLabel, flightOf, flightRange, shortDate, shortTimestamp } from "@workspace/ops-contracts/campaign-flight"
import { linkedCampaignRows } from "@workspace/ops-contracts/campaign-change-format"
import { HEALTH_LABEL, HEALTH_TONE, compactOrDash, percentOrDash } from "@workspace/ops-contracts/report-format"

import { OrgNotice } from "@/components/account-gate"
import { SkeletonCampaignDetail } from "@/components/app/skeleton"
import { ApprovedArtwork, ClosedArtwork } from "@/components/campaigns/approved-artwork"
import { CampaignCopy } from "@/components/campaigns/campaign-copy"
import { CreativePicker } from "@/components/campaigns/creative-picker"
import { FORMAT_NAMES, budgetOf, campaignJourney, campaignPill, sentBack, uiTone } from "@/lib/campaign-view"
import { usePlatformFlag } from "@/lib/flags"
import { goToTab } from "@/lib/navigation"
import { useFinanceSummary, useReportCampaigns } from "@/lib/use-analytics"
import {
  formatCampaignError,
  useCampaign,
  useDeleteCampaign,
  useDownloadFile,
  useWithdrawCampaign,
} from "@/lib/use-campaigns"
import { useOrgPermissions } from "@/lib/use-org"

const EDITABLE_STATUSES = new Set(["draft", "changes_requested", "rejected"])

/** One sentence under the name: what's happening with it right now. */
function situation(c: CampaignDto): string {
  const where = c.market ? ` in ${c.market}` : ""
  switch (c.status) {
    case "draft":
      return "Only your team can see this. Finish it and send it to us when you're ready."
    case "submitted":
      return "Our team is checking it, usually within a day or two. You can't edit it while we do."
    case "changes_requested":
      return "Our team reviewed this and needs a change before it can run."
    case "rejected":
      return "Our team reviewed this and couldn't approve it as it is."
    case "cancelled":
      return "This campaign was withdrawn and won't run."
  }
  if (c.flight_phase === "live") return `Your artwork is playing${where}${c.ends_on ? ` until ${shortDate(c.ends_on)}` : ""}.`
  if (c.flight_phase === "scheduled" && c.starts_on) return `Approved. It starts playing${where} on ${shortDate(c.starts_on)}.`
  if (c.flight_phase === "completed" && c.ends_on) return `It finished playing${where} on ${shortDate(c.ends_on)}.`
  return "Approved, with no dates set yet."
}

function Figure({ label, value, hint }: { label: string; value: string; hint?: string | null }) {
  const ui = useUi()
  return (
    <View style={{ width: "47%", flexGrow: 1, gap: 2 }}>
      <Text style={{ ...type.meta, color: ui.muted }}>{label}</Text>
      <Text style={type.amount}>{value}</Text>
      {hint ? <Text style={{ ...type.meta, color: ui.muted }}>{hint}</Text> : null}
    </View>
  )
}

export default function CampaignDetailScreen() {
  const { id: rawId } = useLocalSearchParams<{ id: string }>()
  const parsed = Number.parseInt(rawId ?? "", 10)
  const id = Number.isFinite(parsed) && parsed > 0 ? parsed : null

  const ui = useUi()
  const router = useRouter()
  const [menuOpen, setMenuOpen] = useState(false)
  const { can } = useOrgPermissions()
  const canReport = can("reports:read")
  const blocked = useBlockedReason() !== null
  const replaceArtwork = usePlatformFlag("artwork_changes")

  const query = useCampaign(id)
  const download = useDownloadFile()
  const remove = useDeleteCampaign()
  const withdraw = useWithdrawCampaign()
  // The same query as the campaign list, so arriving from it costs nothing.
  const reportQuery = useReportCampaigns({ range: "all" }, {}, { enabled: canReport })
  const finance = useFinanceSummary({ range: "30d" }, { enabled: can("billing:read") })

  const back = () => (router.canGoBack() ? router.back() : router.replace("/campaigns"))
  const c = query.data

  if (!c) {
    // A disabled query stays pending forever, so a junk id has to be told apart from loading.
    return (
      <Screen header={<StackHeader onBack={back} />}>
        {id != null && query.isPending ? (
          <SkeletonCampaignDetail />
        ) : query.error ? (
          <LoadError message={formatCampaignError(query.error)} onRetry={() => void query.refetch()} />
        ) : (
          <Card>
            <EmptyState icon="volume-2" title="Campaign not found" detail="It may have been deleted, or it belongs to another account." />
          </Card>
        )}
      </Screen>
    )
  }

  const pill = campaignPill(c)
  const journey = campaignJourney(c)
  const budget = budgetOf(c)
  const flight = flightOf(c.starts_on, c.ends_on)
  const report = reportQuery.data?.items.find((row) => row.id === c.id)
  const delivering = report && report.playsScheduled > 0 ? report : null
  const canEdit = EDITABLE_STATUSES.has(c.status) && can("campaigns:write")
  const booked = c.status === "approved" && !!c.starts_on && !!c.ends_on
  const canDelete = c.status === "draft" && can("campaigns:write")
  const canWithdraw = can("campaigns:submit") && canWithdrawCampaign(c, nairobiDay(new Date()))
  const actionError = remove.error ?? withdraw.error ?? download.error

  // Why an unfunded campaign hasn't gone to review. A payment covers a negative balance first.
  const available = finance.data?.availableKes
  const shortKes = canEdit && !c.funded_at && available != null && budget ? dueNowKes(budget - (report?.spentKes ?? 0), available) : 0

  const edit = () => router.push({ pathname: "/campaigns/new", params: { id: String(c.id) } })
  const proof = () =>
    download.mutate({
      path: `/v1/customer/campaigns/${c.id}/proof-of-play`,
      filename: exportFileName("proof of play", c.name, "pdf"),
    })

  function confirmDelete() {
    if (!c) return
    Alert.alert(
      "Delete this draft?",
      `"${c.name}" will be deleted. Its artwork stays in your Media Library, and any payment you made stays in your balance.`,
      [
        { text: "Keep it", style: "cancel" },
        {
          text: "Delete draft",
          style: "destructive",
          onPress: () => remove.mutate(c.id, { onSuccess: () => goToTab(router, "/campaigns") }),
        },
      ],
    )
  }

  function confirmWithdraw() {
    if (!c) return
    Alert.alert(
      "Withdraw this campaign?",
      (c.funded_at
        ? `"${c.name}" won't run, and its ${formatKes(budget ?? 0)} budget goes back to your available balance, to use on another campaign or refund. This can't be undone.`
        : `"${c.name}" won't run. This can't be undone.`) + (c.continued_by?.length ? " Campaigns linked to it aren't withdrawn." : ""),
      [
        { text: "Keep it", style: "cancel" },
        { text: "Withdraw", style: "destructive", onPress: () => withdraw.mutate(c.id) },
      ],
    )
  }

  /** Closes the sheet first: iOS can't show an alert or the share sheet over an open modal. */
  const fromMenu = (action: () => void) => () => {
    setMenuOpen(false)
    setTimeout(action, 350)
  }
  const hasMenu = canEdit || booked || canDelete || canWithdraw

  const linked = linkedCampaignRows(c)

  const details: [string, string][] = [
    ["Markets", c.market ?? "Not set"],
    ...(c.corridors ? ([["Corridors", c.corridors]] as [string, string][]) : []),
    ["Goals", describeCampaignObjectives(c.objective)],
    ["Where it plays", FORMAT_NAMES[c.format] ?? c.format],
    ...bookingRows(c),
    ["Created", [shortTimestamp(c.created_at), c.created_by_name].filter(Boolean).join(" · ")],
    ...(c.submitted_at ? ([["Sent for review", shortTimestamp(c.submitted_at)]] as [string, string][]) : []),
    ...(c.reviewed_at && c.status === "approved" ? ([["Approved", shortTimestamp(c.reviewed_at)]] as [string, string][]) : []),
    ...(c.funded_at
      ? ([["Funded", shortTimestamp(c.funded_at)]] as [string, string][])
      : c.status === "approved"
        ? ([["Funded", "Not yet"]] as [string, string][])
        : []),
  ]

  return (
    <>
      <Screen
        refreshing={query.isRefetching}
        onRefresh={() => {
          void query.refetch()
          if (canReport) void reportQuery.refetch()
        }}
        header={
          <StackHeader onBack={back}>
            {hasMenu ? <IconButton icon="more-horizontal" label="More options" onPress={() => setMenuOpen(true)} /> : null}
          </StackHeader>
        }
        footer={
          canEdit ? (
            <BlockableButton
              label={sentBack(c) ? "Make the changes" : shortKes > 0 ? "Pay and submit" : "Continue"}
              onPress={edit}
              style={{ flex: 1 }}
            />
          ) : booked ? (
            <>
              <Button label="Proof of play" icon="file-text" loading={download.isPending} onPress={proof} style={{ flex: 1 }} />
              <IconButton icon="map" label="See on the map" size={56} onPress={() => router.push(`/map?campaign=${c.id}`)} />
            </>
          ) : undefined
        }
      >
        <OrgNotice />
        <View style={{ gap: 8 }}>
          <Pill {...pill} />
          <Text style={{ ...type.title, fontSize: 30, lineHeight: 34 }} accessibilityRole="header">
            {c.name}
          </Text>
          <Text style={{ ...type.body, color: ui.muted }}>{situation(c)}</Text>
        </View>

        {actionError ? <LoadError message={formatCampaignError(actionError)} /> : null}

        {sentBack(c) ? (
          <View style={{ padding: 14, gap: 8, borderRadius: 14, backgroundColor: ui.badSoft }}>
            <Text style={{ ...type.meta, fontWeight: "700", color: ui.onBadSoft }}>From our team</Text>
            {/* Word for word: the email about this decision carries the same text. */}
            <Text style={{ fontSize: 16, lineHeight: 23, color: ui.onBadSoft }}>
              {c.review_reason ?? "Our team asked for changes before this can be approved."}
            </Text>
          </View>
        ) : null}

        {shortKes > 0 && c.status === "draft" ? (
          <Notice
            tone="review"
            icon="credit-card"
            title={`${formatKes(shortKes)} still to pay`}
            detail="A campaign goes to our team once your available balance covers its budget."
          />
        ) : c.status === "draft" && available != null && budget && !c.funded_at ? (
          <Notice
            tone="review"
            title="Not sent for review yet"
            detail="Your wallet covers this budget. Continue to check the space is still free, then submit."
          />
        ) : null}

        <Card>
          {journey ? <Journey steps={journey} /> : null}
          {journey ? <View style={{ height: 1, backgroundColor: ui.hairline }} /> : null}
          <View style={{ flexDirection: "row", alignItems: "flex-end", justifyContent: "space-between", gap: 12 }}>
            <View style={{ gap: 2, flexShrink: 1 }}>
              <Text style={{ ...type.meta, color: ui.muted }}>
                {flight.kind === "unscheduled"
                  ? "Flight"
                  : c.status === "approved"
                    ? `Flight · ${flightLabel(flight).toLowerCase()}`
                    : `${flight.totalDays} day${flight.totalDays === 1 ? "" : "s"} requested`}
              </Text>
              <Text style={{ ...type.row, fontSize: 16 }}>{flightRange(c.starts_on, c.ends_on)}</Text>
            </View>
            <View style={{ gap: 2, alignItems: "flex-end" }}>
              <Text style={{ ...type.meta, fontWeight: "600", color: c.funded_at ? ui.moneyText : ui.muted }}>
                {!c.funded_at ? "Budget, not paid yet" : c.flight_phase === "completed" ? "Paid from your wallet" : "Held in your wallet"}
              </Text>
              <Text style={{ ...type.section, fontSize: 22, lineHeight: 28, fontWeight: "800" }}>
                {budget === null ? "Not set" : formatKes(budget)}
              </Text>
            </View>
          </View>
          {booked && flight.kind === "running" ? <ProgressBar fraction={flight.fraction} /> : null}
        </Card>

        {delivering ? (
          <Card>
            <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 12 }}>
              <Figure
                label="Plays delivered"
                value={delivering.playsDelivered.toLocaleString("en-KE")}
                hint={`of ${delivering.playsScheduled.toLocaleString("en-KE")} scheduled`}
              />
              <Figure label="Delivery rate" value={percentOrDash(delivering.deliveryRate)} />
              <Figure label="Est. impressions" value={compactOrDash(delivering.impressions.likely)} />
              {delivering.spentKes !== null ? (
                <Figure
                  label="Spent"
                  value={formatKes(delivering.spentKes)}
                  hint={delivering.budgetKes !== null ? `of ${formatKes(delivering.budgetKes)}` : null}
                />
              ) : null}
            </View>
            {delivering.health.level !== "on_track" ? (
              <View style={{ gap: 6 }}>
                <Pill label={HEALTH_LABEL[delivering.health.level]} tone={uiTone(HEALTH_TONE[delivering.health.level])} />
                <Text style={{ ...type.meta, color: ui.muted }}>{delivering.health.reason}</Text>
              </View>
            ) : null}
            <Button
              kind="secondary"
              size="medium"
              label="Full report"
              icon="bar-chart-2"
              onPress={() => router.push(`/reports/campaigns/${c.id}`)}
            />
          </Card>
        ) : canReport && booked ? (
          <Card flush>
            <Row
              icon="bar-chart-2"
              title="Campaign report"
              detail="Delivery numbers appear here once it's reporting"
              onPress={() => router.push(`/reports/campaigns/${c.id}`)}
            />
          </Card>
        ) : null}

        <CampaignCopy campaign={c} />

        {linked.length > 0 ? (
          <View style={{ gap: 10 }}>
            <Text style={type.card} accessibilityRole="header">
              Linked campaigns
            </Text>
            <Card flush>
              <Divided>
                {linked.map((row) => (
                  <Row key={row.id} title={row.name} detail={row.detail} onPress={() => router.push(`/campaigns/${row.id}`)} />
                ))}
              </Divided>
            </Card>
          </View>
        ) : null}

        <Card flush>
          <Divided>
            {details.map(([label, value]) => (
              <InfoRow key={label} label={label} value={value} />
            ))}
          </Divided>
        </Card>

        <View style={{ gap: 10 }}>
          <Text style={type.card} accessibilityRole="header">
            Artwork
          </Text>
          {canEdit ? (
            <>
              <ClosedArtwork campaign={c} />
              <CreativePicker
                campaignId={c.id}
                format={c.format as CampaignFormat}
                creatives={c.creatives}
                disabled={blocked || !can("creatives:write")}
              />
            </>
          ) : (
            <ApprovedArtwork campaign={c} replaceOn={replaceArtwork} />
          )}
        </View>
      </Screen>

      <Sheet visible={menuOpen} onClose={() => setMenuOpen(false)} title={c.name}>
        <Card flush>
          <Divided>
            {canEdit ? <Row icon="edit-2" title="Edit details" onPress={blocked ? undefined : fromMenu(edit)} /> : null}
            {booked && canReport ? (
              <Row icon="bar-chart-2" title="Campaign report" onPress={fromMenu(() => router.push(`/reports/campaigns/${c.id}`))} />
            ) : null}
            {booked ? <Row icon="file-text" title="Proof of play" detail="PDF record of delivery" onPress={fromMenu(proof)} /> : null}
            {canWithdraw ? (
              <Row icon="corner-up-left" title="Withdraw campaign" detail="Stops it before it runs" onPress={fromMenu(confirmWithdraw)} />
            ) : null}
            {canDelete ? (
              <Row
                icon="trash-2"
                tone="bad"
                title="Delete draft"
                onPress={blocked ? undefined : fromMenu(confirmDelete)}
              />
            ) : null}
          </Divided>
        </Card>
      </Sheet>
    </>
  )
}
