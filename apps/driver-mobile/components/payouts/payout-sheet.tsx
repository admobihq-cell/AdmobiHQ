import { useRouter } from "expo-router"
import { View } from "react-native"
import { BigAmount, Card, Divided, Icon, InfoRow, Pill, Row, Sheet, Text, type, useUi } from "@workspace/mobile-ui"
import type { DriverPayoutDto } from "@workspace/ops-contracts"

import { formatKes, monthName, payoutKind, payoutLook, shortDate } from "@/lib/driver-payouts"

type Stop = { title: string; detail: string; state: "done" | "now" | "todo" | "failed" }

/** `to` is where payouts go today, so it's only claimed for money that hasn't landed yet. */
function stops(p: DriverPayoutDto, to: string): Stop[] {
  const month = monthName(p.periodMonth)
  const saved: Stop = {
    title: "Saved",
    detail: `Admobi worked out your ${month} pay`,
    state: p.status === "pending" ? "now" : "done",
  }
  if (payoutKind(p.status) === "failed") {
    return p.status === "reversed"
      ? [saved, { title: "Reversed", detail: "The money was sent, then came back to Admobi", state: "failed" }]
      : [saved, { title: "Didn't go through", detail: `${to} couldn't receive it`, state: "failed" }]
  }
  const paid = p.status === "settled"
  return [
    saved,
    { title: paid ? "Sent" : "Sending", detail: paid ? "Admobi sent the money" : `To ${to}`, state: paid ? "done" : p.status === "processing" ? "now" : "todo" },
    {
      title: "Paid",
      detail: paid ? (p.paidAt ? `Landed ${shortDate(p.paidAt)}` : "Landed") : "We'll tell you when it lands",
      state: paid ? "done" : "todo",
    },
  ]
}

function Timeline({ items }: { items: Stop[] }) {
  const ui = useUi()
  return (
    <View>
      {items.map((s, i) => {
        const color = { done: ui.ink, now: ui.money, todo: ui.track, failed: ui.bad }[s.state]
        const last = i === items.length - 1
        return (
          <View
            key={s.title}
            accessible
            accessibilityLabel={`${s.title}, ${{ done: "done", now: "in progress", todo: "not yet", failed: "stopped here" }[s.state]}. ${s.detail}`}
            style={{ flexDirection: "row", gap: 14 }}
          >
            <View style={{ alignItems: "center" }}>
              <View
                style={{
                  width: 24,
                  height: 24,
                  borderRadius: 12,
                  alignItems: "center",
                  justifyContent: "center",
                  borderWidth: s.state === "now" ? 7 : 2,
                  borderColor: color,
                  backgroundColor: s.state === "done" || s.state === "failed" ? color : undefined,
                }}
              >
                {s.state === "done" ? <Icon name="check" size={13} color={ui.onInk} /> : null}
                {s.state === "failed" ? <Icon name="x" size={13} color="#FFFFFF" /> : null}
              </View>
              {last ? null : <View style={{ flex: 1, width: 2, backgroundColor: s.state === "done" ? ui.ink : ui.track }} />}
            </View>
            <View style={{ flex: 1, gap: 1, paddingBottom: last ? 0 : 18 }}>
              <Text style={{ ...type.row, color: s.state === "failed" ? ui.onBadSoft : s.state === "todo" ? ui.muted : ui.text }}>
                {s.title}
              </Text>
              <Text style={{ ...type.meta, color: ui.muted }}>{s.detail}</Text>
            </View>
          </View>
        )
      })}
    </View>
  )
}

/** One payout: where it has got to, and what to do about it. */
export function PayoutSheet({
  payout,
  destination,
  onClose,
}: {
  payout: DriverPayoutDto | null
  destination: string | null
  onClose: () => void
}) {
  const router = useRouter()
  if (!payout) return null
  const look = payoutLook(payout)
  const month = monthName(payout.periodMonth)
  const go = (open: () => void) => {
    onClose()
    open()
  }
  return (
    <Sheet visible onClose={onClose} title={`${month} payout`}>
      <View style={{ alignItems: "center", gap: 8 }}>
        <BigAmount value={payout.amountKes} />
        <View>
          <Pill tone={look.tone} label={look.label} />
        </View>
      </View>
      <Card>
        <Timeline items={stops(payout, destination ?? "your account")} />
      </Card>
      <Card flush>
        <Divided>
          {payoutKind(payout.status) === "onItsWay" && destination ? <InfoRow label="Going to" value={destination} /> : null}
          <InfoRow label="For" value={`Driving in ${month}`} />
          <InfoRow label="Reference" value={`Payout #${payout.id}`} />
        </Divided>
      </Card>
      <Card flush>
        <Divided inset={66}>
          <Row icon="credit-card" title="Payout details" onPress={() => go(() => router.push("/settings/payout"))} />
          <Row
            icon="message-circle"
            title="Ask about this payout"
            onPress={() =>
              go(() =>
                router.push({
                  pathname: "/settings/support/new",
                  params: { category: "billing", subject: `${month} payout, ${formatKes(payout.amountKes)} (#${payout.id})` },
                }),
              )
            }
          />
        </Divided>
      </Card>
    </Sheet>
  )
}
