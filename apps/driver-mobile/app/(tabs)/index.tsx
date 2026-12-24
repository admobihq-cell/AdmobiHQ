import { useScrollToTop } from "@react-navigation/native"
import { useUser } from "@clerk/expo"
import { useRouter, type Href } from "expo-router"
import { useRef, useState, type ReactNode } from "react"
import { Pressable, View, type ScrollView } from "react-native"
import { useSafeAreaInsets } from "react-native-safe-area-context"
import {
  BigAmount,
  Button,
  Card,
  CardHeader,
  EDGE,
  GAP,
  Icon,
  IconButton,
  LoadError,
  MoneyBand,
  Pill,
  Row,
  Screen,
  Text,
  radii,
  type,
  useUi,
} from "@workspace/mobile-ui"
import { PAYOUT_STAGES, payoutDestinationLabel, payoutFocus, type DriverPayoutDto } from "@workspace/ops-contracts"

import { LightStatusBar } from "@/components/app/light-status-bar"
import { SkeletonListRows } from "@/components/app/skeleton"
import { PayoutRow } from "@/components/payouts/payout-row"
import { PayoutSheet } from "@/components/payouts/payout-sheet"
import { RoundAction } from "@/components/payouts/round-action"
import { withProfileGate } from "@/components/profile-setup/with-profile-gate"
import { UserAvatar } from "@/components/settings/user-avatar"
import { formatKes, monthName, shortDate, useDriverPayouts } from "@/lib/driver-payouts"
import { useDriverProfile } from "@/lib/driver-profile"
import { usePlatformFlags } from "@/lib/flags"
import { useDriverInbox } from "@/lib/use-driver-inbox"

function greeting(): string {
  const hour = new Date().getHours()
  return hour < 12 ? "Good morning" : hour < 17 ? "Good afternoon" : "Good evening"
}

/** The band without the terracotta: that colour is for money coming in, never for a problem or a blank. */
function PlainBand({ children }: { children: ReactNode }) {
  const ui = useUi()
  const insets = useSafeAreaInsets()
  return (
    <View
      style={{
        backgroundColor: ui.card,
        borderBottomLeftRadius: radii.sheet,
        borderBottomRightRadius: radii.sheet,
        borderWidth: 1,
        borderTopWidth: 0,
        borderColor: ui.border,
        paddingTop: insets.top + 14,
        paddingHorizontal: EDGE,
        paddingBottom: 18,
        gap: 18,
      }}
    >
      {children}
    </View>
  )
}

/** Saved, Sending, Paid, on the terracotta band. */
function Stages({ stage }: { stage: number }) {
  const ui = useUi()
  return (
    <View style={{ flexDirection: "row", gap: 6 }} accessible accessibilityLabel={`Payout progress: ${PAYOUT_STAGES[stage]}`}>
      {PAYOUT_STAGES.map((label, i) => (
        <View key={label} style={{ flex: 1, gap: 6 }}>
          <View style={{ height: 6, borderRadius: 3, backgroundColor: i <= stage ? ui.onMoney : "rgba(255, 255, 255, 0.28)" }} />
          <Text style={{ ...type.meta, fontWeight: i === stage ? "700" : "400", color: i <= stage ? ui.onMoney : ui.onMoneyMuted }}>
            {label}
          </Text>
        </View>
      ))}
    </View>
  )
}

function FirstPayoutSteps({ to }: { to: string }) {
  const ui = useUi()
  return (
    <View style={{ gap: 12 }}>
      {["Drive with your screen on", "Admobi works out your pay when the month ends", `It's sent to ${to}`].map((text, i) => (
        <View key={text} style={{ flexDirection: "row", alignItems: "center", gap: 12 }}>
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
          <Text style={{ ...type.body, flex: 1 }}>{text}</Text>
        </View>
      ))}
    </View>
  )
}

/** Home answers one question first: where is my money? */
function HomeScreen() {
  const ui = useUi()
  const router = useRouter()
  const scrollRef = useRef<ScrollView>(null)
  useScrollToTop(scrollRef)
  const { user } = useUser()
  const { profile, refetch: refetchProfile } = useDriverProfile()
  const payouts = useDriverPayouts()
  const inbox = useDriverInbox()
  const flags = usePlatformFlags()
  const [open, setOpen] = useState<DriverPayoutDto | null>(null)

  const go = (href: Href) => router.push(href)
  const fullName = user?.fullName ?? profile?.full_name ?? null
  const destination = profile ? payoutDestinationLabel(profile) : null
  const to = destination ?? "your M-Pesa or bank"
  const data = payouts.data
  const focus = data ? payoutFocus(data) : null
  const onMoney = focus?.kind === "in_flight" || focus?.kind === "paid"
  const Band = onMoney ? MoneyBand : PlainBand
  const fg = onMoney ? ui.onMoney : ui.text
  const soft = onMoney ? ui.onMoneyMuted : ui.muted
  const news = inbox.items.find((i) => i.source === "announcement" && !i.read)

  const actions = (
    <View style={{ flexDirection: "row", gap: 8 }}>
      {focus?.kind === "problem" ? null : (
        <RoundAction icon="credit-card" label="Payout details" onMoney={onMoney} onPress={() => go("/settings/payout")} />
      )}
      <RoundAction icon="file-text" label="Reports" onMoney={onMoney} onPress={() => go("/reports")} />
      {flags.deliveries ? <RoundAction icon="map" label="Routes" onMoney={onMoney} onPress={() => go("/routes")} /> : null}
      <RoundAction
        icon="help-circle"
        label={focus?.kind === "problem" ? "Talk to us" : "Get help"}
        onMoney={onMoney}
        onPress={() => go("/settings/support")}
      />
    </View>
  )

  return (
    <>
      <Screen
        scrollRef={scrollRef}
        flush
        refreshing={payouts.isRefetching}
        onRefresh={() => {
          void payouts.refetch()
          void inbox.refetch()
          void refetchProfile()
        }}
      >
        {onMoney ? <LightStatusBar /> : null}
        <Band>
          <View style={{ flexDirection: "row", alignItems: "center", gap: 12 }}>
            <Pressable onPress={() => go("/settings")} accessibilityRole="button" accessibilityLabel="Your account" hitSlop={4}>
              <UserAvatar imageUrl={user?.imageUrl} name={fullName} size={44} solid />
            </Pressable>
            <View style={{ flex: 1 }}>
              <Text style={{ ...type.meta, color: soft }}>{focus?.kind === "none" ? "Welcome to Admobi" : greeting()}</Text>
              <Text style={{ ...type.card, fontSize: 19, lineHeight: 24, color: fg }} numberOfLines={1}>
                {user?.firstName ?? fullName?.split(" ")[0] ?? "Driver"}
              </Text>
            </View>
            <IconButton icon="search" label="Search" tone={onMoney ? "onMoney" : "fill"} onPress={() => go("/search")} />
            <IconButton
              icon="bell"
              label="Updates"
              tone={onMoney ? "onMoney" : "fill"}
              badge={inbox.unreadCount}
              onPress={() => go("/notifications")}
            />
          </View>

          {!focus ? (
            payouts.isError ? (
              <LoadError
                message="Your money is safe. Check your connection and try again."
                onRetry={() => void payouts.refetch()}
              />
            ) : (
              <SkeletonListRows count={2} />
            )
          ) : focus.kind === "none" ? (
            <>
              <Text style={type.heading} accessibilityRole="header">
                Your first payout comes at the start of next month
              </Text>
              <FirstPayoutSteps to={to} />
              {actions}
            </>
          ) : focus.kind === "problem" ? (
            <>
              <View style={{ alignItems: "center", gap: 8 }}>
                <View>
                  <Pill
                    tone="bad"
                    label={`${monthName(focus.payout.periodMonth)} payout ${focus.payout.status === "reversed" ? "was reversed" : "didn't go through"}`}
                  />
                </View>
                <BigAmount value={focus.payout.amountKes} />
                <Text style={{ ...type.body, color: ui.muted, textAlign: "center" }}>
                  {focus.payout.status === "reversed" ? "The money came back to us" : `${to} couldn't receive it`}. Your money is
                  safe with Admobi. Check your payout details, and tell us if anything is wrong.
                </Text>
              </View>
              <Button label="Check payout details" onPress={() => go("/settings/payout")} />
              {actions}
            </>
          ) : (
            <>
              <View style={{ alignItems: "center", gap: 8 }}>
                <Text style={{ ...type.label, color: soft }}>
                  {monthName(focus.payout.periodMonth)} payout · {focus.kind === "paid" ? "Paid" : "On its way"}
                </Text>
                <BigAmount value={focus.payout.amountKes} onMoney />
                <Text style={{ ...type.body, color: fg, textAlign: "center" }}>
                  {focus.kind === "paid"
                    ? focus.payout.paidAt
                      ? `It landed on ${shortDate(focus.payout.paidAt)}`
                      : "It has landed"
                    : focus.stage === 0
                      ? `Saved, and next to go to ${to}`
                      : `Sending now to ${to}`}
                </Text>
              </View>
              <Stages stage={focus.stage} />
              <Button kind="onMoney" label="View payout" onPress={() => setOpen(focus.payout)} />
              {actions}
            </>
          )}
        </Band>

        <View style={{ paddingHorizontal: EDGE, gap: GAP }}>
          {data ? (
            <Card flush>
              <CardHeader
                title="Recent payouts"
                detail={data.summary.paidThisYearKes > 0 ? `${formatKes(data.summary.paidThisYearKes)} this year` : undefined}
              />
              {data.items.length === 0 ? (
                <Text style={{ ...type.body, color: ui.muted, paddingHorizontal: 14, paddingTop: 4, paddingBottom: 14 }}>
                  Nothing here yet. Each monthly payout is added the moment Admobi saves it.
                </Text>
              ) : (
                <>
                  {data.items.slice(0, 3).map((p) => (
                    <PayoutRow key={p.id} payout={p} onPress={() => setOpen(p)} />
                  ))}
                  <Pressable
                    onPress={() => go("/earnings")}
                    accessibilityRole="button"
                    accessibilityLabel="See all payouts"
                    style={({ pressed }) => ({
                      minHeight: 48,
                      alignItems: "center",
                      justifyContent: "center",
                      borderTopWidth: 1,
                      borderTopColor: ui.hairline,
                      backgroundColor: pressed ? ui.hairline : undefined,
                    })}
                  >
                    <Text style={type.row}>See all</Text>
                  </Pressable>
                </>
              )}
            </Card>
          ) : null}

          {news ? (
            <Card flush>
              <Row icon="volume-2" title={news.title} detail={news.body} onPress={() => go("/notifications")} />
            </Card>
          ) : null}
          {/* Room to scroll the last card clear of the SOS button. */}
          <View style={{ height: 72 }} />
        </View>
      </Screen>
      <PayoutSheet payout={open} destination={destination} onClose={() => setOpen(null)} />
    </>
  )
}

export default withProfileGate(HomeScreen)
