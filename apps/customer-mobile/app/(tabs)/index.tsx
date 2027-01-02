import { useScrollToTop } from "@react-navigation/native"
import { useQueryClient } from "@tanstack/react-query"
import { useUser } from "@clerk/expo"
import { useRouter, type Href } from "expo-router"
import { useRef } from "react"
import { Pressable, type ScrollView, View } from "react-native"
import {
  BigAmount,
  BlockableButton,
  Button,
  Card,
  CardHeader,
  EDGE,
  GAP,
  Icon,
  IconButton,
  LoadError,
  MoneyBand,
  Notice,
  ProgressBar,
  Row,
  SavedNote,
  Screen,
  SkeletonAmount,
  SkeletonRows,
  Text,
  TourTarget,
  radii,
  toneColors,
  type,
  useBlockedReason,
  useHideAmounts,
  useUi,
  type IconName,
} from "@workspace/mobile-ui"
import { formatKes, type AdvertiserPermission, type CampaignDto } from "@workspace/ops-contracts"
import { buildAttentionItems } from "@workspace/ops-contracts/attention"
import { shortDate } from "@workspace/ops-contracts/campaign-flight"
import { percentOrDash } from "@workspace/ops-contracts/report-format"

import { OrgNotice } from "@/components/account-gate"
import { LightStatusBar } from "@/components/app/light-status-bar"
import { ResultsCard } from "@/components/home/results-card"
import { SetupNudge } from "@/components/home/setup-nudge"
import { budgetOf, campaignMoment, campaignPill, plainKes, sentBack, uiTone } from "@/lib/campaign-view"
import { formatRelativeTime } from "@/lib/notifications-data"
import { ANALYTICS_QUERY_KEY } from "@/lib/analytics-client"
import { useFinanceSummary, useReportCampaigns, useReportOverview } from "@/lib/use-analytics"
import { formatCampaignError, useCampaigns } from "@/lib/use-campaigns"
import { useCustomerInbox } from "@/lib/use-customer-inbox"
import { useOrgPermissions } from "@/lib/use-org"

/** The balance, its warnings and what needs attention always cover the last 30 days, whatever the results show. */
const RANGE = { range: "30d" }

function greeting(): string {
  const hour = new Date().getHours()
  return hour < 12 ? "Good morning" : hour < 18 ? "Good afternoon" : "Good evening"
}

function initials(name: string): string {
  return name
    .split(/\s+/)
    .slice(0, 2)
    .map((word) => word[0] ?? "")
    .join("")
    .toUpperCase()
}

/** What's worth seeing first: running, then waiting on review. */
const HOME_ORDER = ["live", "submitted"] as const
const homeRank = (c: CampaignDto) =>
  HOME_ORDER.indexOf((c.status === "submitted" ? "submitted" : c.flight_phase) as (typeof HOME_ORDER)[number])

const CAMPAIGN_ICON: Record<string, IconName> = { live: "activity", submitted: "clock" }

function BandAction({ icon, label, onPress, blockable = false }: { icon: IconName; label: string; onPress: () => void; /** Off while the account is restricted. */ blockable?: boolean }) {
  const ui = useUi()
  const reason = useBlockedReason()
  const off = blockable && reason !== null
  return (
    <Pressable
      onPress={onPress}
      disabled={off}
      accessibilityRole="button"
      accessibilityState={{ disabled: off }}
      accessibilityHint={off ? (reason ?? undefined) : undefined}
      style={({ pressed }) => ({ flex: 1, alignItems: "center", gap: 8, opacity: off ? 0.45 : pressed ? 0.8 : 1 })}
    >
      <View
        style={{
          width: 56,
          height: 56,
          borderRadius: radii.button,
          backgroundColor: "rgba(255, 255, 255, 0.16)",
          alignItems: "center",
          justifyContent: "center",
        }}
      >
        <Icon name={icon} size={22} color={ui.onMoney} />
      </View>
      <Text style={{ ...type.meta, fontWeight: "600", color: ui.onMoney, textAlign: "center" }}>{label}</Text>
    </Pressable>
  )
}

function FirstVisit({ onStart }: { onStart?: () => void }) {
  const ui = useUi()
  const steps = [
    ["Tell us what you're promoting", "Where, which areas, what goal"],
    ["Add your artwork", "Image or video, we'll check it fits"],
    ["Set a budget, send it to us", "We review it, then it goes live"],
  ]
  return (
    <View style={{ gap: GAP, paddingTop: 6 }}>
      <TourTarget id="home-campaigns" style={{ gap: 6 }}>
        <Text style={type.heading} accessibilityRole="header">
          Put your brand on the road
        </Text>
        <Text style={{ ...type.body, color: ui.muted }}>Your artwork plays on taxi tops and delivery bikes across Nairobi.</Text>
      </TourTarget>
      <Card flush style={{ paddingVertical: 8 }}>
        {steps.map(([title, detail], i) => (
          <Row
            key={title}
            title={title!}
            detail={detail}
            tile={
              <View
                style={{
                  width: 32,
                  height: 32,
                  borderRadius: 16,
                  alignItems: "center",
                  justifyContent: "center",
                  backgroundColor: i === 0 ? ui.ink : ui.fill,
                }}
              >
                <Text style={{ ...type.label, fontWeight: "700", color: i === 0 ? ui.onInk : ui.text }}>{i + 1}</Text>
              </View>
            }
          />
        ))}
      </Card>
      {onStart ? (
        <TourTarget id="home-new-campaign">
          <Button label="Start your first campaign" onPress={onStart} />
        </TourTarget>
      ) : null}
    </View>
  )
}

export default function HomeScreen() {
  const { hideAll } = useHideAmounts()
  const ui = useUi()
  const router = useRouter()
  const queryClient = useQueryClient()
  const scrollRef = useRef<ScrollView>(null)
  useScrollToTop(scrollRef)
  const { user } = useUser()
  const { org, can, isLoading: orgLoading, failed: orgFailed, retry: retryOrg } = useOrgPermissions()
  const canBilling = can("billing:read")
  const canReports = can("reports:read")
  const canCreate = can("campaigns:write")
  // Until we know what they may do, the band keeps the shape most people get. The screens behind it check for themselves.
  const may = (permission: AdvertiserPermission) => orgLoading || can(permission)
  const blocked = useBlockedReason() !== null

  const campaignsQuery = useCampaigns()
  const inbox = useCustomerInbox()
  const finance = useFinanceSummary(RANGE, { enabled: canBilling })
  const report = useReportOverview(RANGE, {}, { enabled: canReports })

  const campaigns = campaignsQuery.data ?? []
  const firstVisit = campaignsQuery.isSuccess && campaigns.length === 0
  const live = campaigns.filter((c) => c.flight_phase === "live").length
  const inReview = campaigns.filter((c) => c.status === "submitted").length
  const shown = campaigns
    .filter((c) => homeRank(c) >= 0)
    .sort((a, b) => homeRank(a) - homeRank(b))
    .slice(0, 3)
  const upcoming = campaigns
    .filter((c) => c.flight_phase === "scheduled" && c.starts_on)
    .sort((a, b) => a.starts_on!.localeCompare(b.starts_on!))
    .slice(0, 4)
  // The whole flight, as on the Campaigns tab, so one campaign never shows two delivery figures.
  const delivery = useReportCampaigns({ range: "all" }, {}, { enabled: canReports && live > 0 })
  const ran = (id: number) => delivery.data?.items.find((row) => row.id === id && row.playsScheduled > 0)?.deliveryRate ?? null

  // Funding and delivery come from the shared rules; anything our team sent back is always here
  // too, because the report rows only cover campaigns that ran.
  const attention = buildAttentionItems({
    finance: canBilling ? finance.data : undefined,
    rows: canReports ? report.data?.ledger.rows : undefined,
    campaigns,
  }).filter((item) => !campaigns.some((c) => sentBack(c) && item.href === `/campaigns/${c.id}`))
  const returned = campaigns.filter(sentBack)

  const f = finance.data
  const available = f ? (f.availableKes ?? 0) : null
  const held = f?.committedKes ?? 0
  const walletLine = !may("billing:read")
    ? "Ask your account owner for billing access"
    : orgFailed || (finance.isError && !f)
      ? "We couldn't load your balance"
      : !f
        ? "Loading your balance"
        : held > 0
          ? `${formatKes(held)} held for campaigns`
          : f.hasLedgerRows
            ? "Nothing held for campaigns"
            : "Add money when you're ready to run a campaign"

  const go = (href: string) => router.push(href as Href)
  const refresh = () => {
    void campaignsQuery.refetch()
    if (orgFailed) retryOrg()
    void inbox.refetch()
    void queryClient.refetchQueries({ queryKey: ANALYTICS_QUERY_KEY, type: "active" })
  }

  const name = org?.name ?? (orgLoading ? "" : (user?.firstName ?? "Admobi"))
  const recent = inbox.items.slice(0, 4)
  return (
    <Screen scrollRef={scrollRef} flush topColor={ui.money} refreshing={campaignsQuery.isRefetching} onRefresh={refresh}>
      <LightStatusBar />
      <MoneyBand>
        <View style={{ flexDirection: "row", alignItems: "center", gap: 12 }}>
          <View
            style={{
              width: 44,
              height: 44,
              borderRadius: radii.tile,
              backgroundColor: "#FAF9F7",
              alignItems: "center",
              justifyContent: "center",
            }}
          >
            <Text style={{ ...type.amount, fontWeight: "800", color: "#1C1A17" }}>{initials(name)}</Text>
          </View>
          <View style={{ flex: 1 }}>
            <Text style={{ ...type.meta, color: ui.onMoneyMuted }}>{firstVisit ? "Welcome" : greeting()}</Text>
            <Text style={{ ...type.card, fontSize: 19, lineHeight: 24, color: ui.onMoney }} numberOfLines={1}>
              {name}
            </Text>
          </View>
          <IconButton icon="search" label="Search" tone="onMoney" onPress={() => go("/search")} />
          <IconButton
            icon="bell"
            label="Notifications"
            tone="onMoney"
            badge={inbox.unreadCount}
            onPress={() => go("/notifications")}
          />
        </View>

        <View style={{ alignItems: "center", gap: 8 }}>
          <Text style={{ ...type.label, color: ui.onMoneyMuted }}>Wallet · available now</Text>
          {may("billing:read") && finance.isPending && !orgFailed ? <SkeletonAmount onMoney /> : <BigAmount value={canBilling ? available : null} onMoney />}
          <Text style={{ ...type.body, color: ui.onMoney, textAlign: "center" }}>{walletLine}</Text>
          {canBilling ? <SavedNote queries={[finance, campaignsQuery]} color={ui.onMoneyMuted} /> : null}
          {orgFailed || (finance.isError && !f) ? (
            <Button kind="onMoneySoft" size="medium" label="Try again" onPress={() => (orgFailed ? retryOrg() : void finance.refetch())} />
          ) : firstVisit && can("billing:write") ? (
            <BlockableButton kind="onMoney" size="medium" label="Top up wallet" onPress={() => go("/billing?topup=")} />
          ) : may("billing:read") ? (
            <Button kind="onMoneySoft" size="medium" label="View wallet" onPress={() => go("/billing")} />
          ) : null}
        </View>

        {firstVisit ? null : (
          <View style={{ flexDirection: "row", gap: 8 }}>
            {may("billing:write") ? <BandAction blockable icon="arrow-up" label="Top up" onPress={() => go("/billing?topup=")} /> : null}
            {may("campaigns:write") ? (
              <TourTarget id="home-new-campaign" style={{ flex: 1, flexDirection: "row" }}>
                <BandAction blockable icon="plus" label="New campaign" onPress={() => go("/campaigns/new")} />
              </TourTarget>
            ) : null}
            <BandAction icon="calendar" label="Calendar" onPress={() => go("/calendar")} />
          </View>
        )}
      </MoneyBand>

      <View style={{ paddingHorizontal: EDGE, gap: GAP }}>
        <OrgNotice />
        {campaignsQuery.error && !campaignsQuery.data ? (
          <LoadError message={formatCampaignError(campaignsQuery.error)} onRetry={() => void campaignsQuery.refetch()} />
        ) : null}

        {returned.map((c) => (
          <Notice
            key={c.id}
            title={c.status === "rejected" ? `${c.name} wasn't approved` : `${c.name} needs changes`}
            detail="Our team left you a note"
            onPress={() => go(`/campaigns/${c.id}`)}
          />
        ))}
        {attention.slice(0, 3).map((item) => (
          <Notice
            key={item.href + item.title}
            tone={uiTone(item.tag.tone)}
            icon={item.href === "/billing" ? "credit-card" : "alert-circle"}
            title={item.title}
            detail={item.meta}
            onPress={() => go(item.href === "/billing" && can("billing:write") && !blocked ? "/billing?topup=" : item.href)}
          />
        ))}

        {!firstVisit && campaignsQuery.data && (canBilling || canReports) ? (
          <ResultsCard canBilling={canBilling} canReports={canReports} onReports={() => go("/reports")} />
        ) : null}

        {firstVisit ? (
          <FirstVisit onStart={canCreate && !blocked ? () => go("/campaigns/new") : undefined} />
        ) : campaignsQuery.isError && !campaignsQuery.data ? null : (
          <TourTarget id="home-campaigns">
            <Card flush>
              <CardHeader title="Campaigns" detail={campaignsQuery.isSuccess ? `${live} live · ${inReview} in review` : undefined} />
              {campaignsQuery.isPending ? (
                <SkeletonRows count={3} end="amount" />
              ) : shown.length === 0 ? (
                <Text style={{ ...type.body, color: ui.muted, paddingHorizontal: 14, paddingVertical: 12 }}>
                  Nothing is running or in review right now.
                </Text>
              ) : (
                shown.map((c) => {
                  const pill = campaignPill(c)
                  const budget = budgetOf(c)
                  const running = c.flight_phase === "live"
                  const rate = running ? ran(c.id) : null
                  return (
                    <View key={c.id}>
                      <Row
                        icon={CAMPAIGN_ICON[HOME_ORDER[homeRank(c)]!]}
                        tone={pill.tone}
                        title={c.name}
                        detail={`${pill.label} · ${running && c.ends_on ? `ends ${shortDate(c.ends_on)}` : campaignMoment(c).split(" · ").pop()}`}
                        detailTone={pill.tone}
                        value={budget === null ? undefined : hideAll(plainKes(budget))}
                        onPress={() => go(`/campaigns/${c.id}`)}
                      />
                      {rate === null ? null : (
                        <View style={{ flexDirection: "row", alignItems: "center", gap: 10, paddingLeft: 66, paddingRight: 14, paddingBottom: 12 }}>
                          <View style={{ flex: 1 }}>
                            <ProgressBar fraction={rate} />
                          </View>
                          <Text style={{ ...type.meta, color: ui.muted }}>{percentOrDash(rate)} delivered</Text>
                        </View>
                      )}
                    </View>
                  )
                })
              )}
              <Pressable
                onPress={() => go("/campaigns")}
                accessibilityRole="button"
                style={({ pressed }) => ({
                  minHeight: 48,
                  alignItems: "center",
                  justifyContent: "center",
                  borderTopWidth: 1,
                  borderTopColor: ui.hairline,
                  backgroundColor: pressed ? ui.hairline : undefined,
                })}
              >
                <Text style={type.row}>See all campaigns</Text>
              </Pressable>
            </Card>
          </TourTarget>
        )}

        {upcoming.length > 0 ? (
          <Card flush>
            <CardHeader title="Coming up" action={{ label: "Calendar", onPress: () => go("/calendar") }} />
            {upcoming.map((c) => (
              <Row
                key={c.id}
                icon="calendar"
                title={c.name}
                detail={`${c.market ?? "No market yet"} · starts ${shortDate(c.starts_on!)}`}
                onPress={() => go(`/campaigns/${c.id}`)}
              />
            ))}
          </Card>
        ) : null}

        <SetupNudge org={org ?? null} />

        {inbox.loading || recent.length > 0 ? (
          <Card flush>
            <CardHeader title="Recent activity" action={{ label: "See all", onPress: () => go("/notifications") }} />
            {inbox.loading ? (
              <SkeletonRows lead="dot" detail={false} end="time" />
            ) : (
              recent.map((item) => (
                <Row
                  key={item.id}
                  title={item.title}
                  tile={
                    <View
                      accessibilityLabel={item.read ? undefined : "New"}
                      style={{
                        width: 8,
                        height: 8,
                        borderRadius: 4,
                        backgroundColor: item.read ? ui.track : toneColors(ui, "money").solid,
                      }}
                    />
                  }
                  trailing={
                    <Text style={{ ...type.meta, color: ui.muted }}>{formatRelativeTime(item.createdAt)}</Text>
                  }
                  onPress={() => {
                    void inbox.setRead(item, true)
                    go(item.href ?? "/notifications")
                  }}
                />
              ))
            )}
          </Card>
        ) : null}
      </View>
    </Screen>
  )
}
