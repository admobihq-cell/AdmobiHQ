import { useMutation } from "@tanstack/react-query"
import { useLocalSearchParams, useRouter, type Href } from "expo-router"
import { useEffect } from "react"
import { View } from "react-native"
import Animated, { Easing, useAnimatedStyle, useReducedMotion, useSharedValue, withRepeat, withTiming } from "react-native-reanimated"
import { BigAmount, Button, Card, Divided, Icon, InfoRow, LoadError, Screen, Text, toneColors, type, useUi, type IconName, type Tone } from "@workspace/mobile-ui"
import { formatDate } from "@workspace/ops-contracts/billing-format"
import { PAYMENT_CHANNELS } from "@workspace/ops-contracts/wallet"

import { useTokenGetter } from "@/lib/auth/use-token-getter"
import { goToTab } from "@/lib/navigation"
import { checkoutCampaign, checkoutUrlFor, openCheckout, openPaystack, usePayment } from "@/lib/payments"
import { formatCampaignError } from "@/lib/use-campaigns"

function Badge({ icon, tone, spinning }: { icon: IconName; tone: Tone; spinning: boolean }) {
  const ui = useUi()
  const still = useReducedMotion()
  const turn = useSharedValue(0)
  useEffect(() => {
    turn.value = spinning && !still ? withRepeat(withTiming(1, { duration: 1400, easing: Easing.linear }), -1) : 0
  }, [spinning, still, turn])
  const style = useAnimatedStyle(() => ({ transform: [{ rotate: `${turn.value * 360}deg` }] }))
  const c = toneColors(ui, tone)
  return (
    <View style={{ width: 120, height: 120, alignItems: "center", justifyContent: "center" }}>
      <Animated.View
        style={[
          { position: "absolute", width: 120, height: 120, borderRadius: 60, borderWidth: 6, borderColor: spinning ? ui.track : c.solid },
          spinning ? { borderTopColor: ui.money } : null,
          style,
        ]}
      />
      <Icon name={icon} size={40} color={spinning ? ui.moneyText : c.fg} />
    </View>
  )
}

function Step({ label, state }: { label: string; state: "done" | "current" | "todo" }) {
  const ui = useUi()
  return (
    <View style={{ flexDirection: "row", alignItems: "center", gap: 12 }} accessible accessibilityLabel={`${label}, ${state === "todo" ? "not yet" : state}`}>
      <View
        style={{
          width: 24,
          height: 24,
          borderRadius: 6,
          alignItems: "center",
          justifyContent: "center",
          borderWidth: state === "done" ? 0 : 2,
          borderColor: state === "current" ? ui.money : ui.track,
          backgroundColor: state === "done" ? ui.goodSoft : undefined,
        }}
      >
        {state === "done" ? <Icon name="check" size={14} color={ui.onGoodSoft} /> : null}
      </View>
      <Text style={{ ...type.body, fontSize: 15, fontWeight: state === "current" ? "700" : "400", color: state === "todo" ? ui.muted : ui.text }}>
        {label}
      </Text>
    </View>
  )
}

/** After Paystack: waiting, then a receipt, or what to do next. Never says "failed" unless Paystack did. */
export default function PaymentScreen() {
  const { reference, amount } = useLocalSearchParams<{ reference: string; amount?: string }>()
  const ui = useUi()
  const router = useRouter()
  const getToken = useTokenGetter()
  const payment = usePayment(reference)
  const view = payment.data
  const kes = view?.amountKes ?? (Number(amount) || null)
  const retry = useMutation({
    mutationFn: (campaignId: number) => checkoutCampaign(getToken, campaignId),
    onSuccess: (start) => void openCheckout(router, start, { replace: true }),
  })

  const leave = (href: Href) => goToTab(router, href)
  const status = view?.status ?? "pending"
  const paid = status === "success"
  // Paid, but not in review: the space went while they paid, or there is more to pay.
  const waiting = view?.campaignSubmitted === false
  const stopped = status === "failed" || status === "abandoned"
  const checkoutUrl = checkoutUrlFor(reference)
  const checking = status === "pending" && !payment.gaveUp && !payment.isError

  const copy = paid
    ? {
        title: "Payment received",
        body: !view?.campaignId
          ? "It's in your wallet and ready to use."
          : waiting
            ? "It's safe in your wallet, but your campaign hasn't gone to review yet. Open it to check the space and submit."
            : "It's in your wallet, and your campaign is with our team for review.",
      }
    : stopped
      ? { title: "Payment didn't go through", body: "Nothing was charged. You can try again." }
      : status === "amount_mismatch"
        ? { title: "We're checking your payment", body: "It needs a manual check. We'll update you within one working day." }
        : payment.isError
          ? { title: "We couldn't check your payment", body: "If money left your account, it will show in your wallet shortly." }
          : payment.gaveUp
            ? { title: "Still confirming", body: "This is taking longer than usual. We'll notify you when it lands." }
            : { title: "Waiting for your payment", body: "Finish paying on the Paystack page. We'll add the money the moment it clears." }

  return (
    <Screen
      footer={
        <View style={{ flex: 1, gap: 4 }}>
          {paid && view?.campaignId ? (
            <Button label={waiting ? "Open campaign" : "Back to campaign"} onPress={() => leave(`/campaigns/${view.campaignId}`)} />
          ) : paid || status === "amount_mismatch" ? (
            <Button label="Back to wallet" onPress={() => leave("/billing")} />
          ) : stopped ? (
            <Button
              label="Try again"
              loading={retry.isPending}
              onPress={() =>
                view?.campaignId ? retry.mutate(view.campaignId) : leave(`/billing?topup=${Math.round(view?.amountKes ?? 0)}` as Href)
              }
            />
          ) : (
            <>
              {/* The same Paystack payment, so opening it twice can't charge twice. */}
              {checkoutUrl ? <Button label="Open payment page" onPress={() => void openPaystack(checkoutUrl)} /> : null}
              <Button
                kind={checkoutUrl ? "secondary" : "primary"}
                label="Check again"
                loading={payment.isFetching && !checking}
                onPress={payment.checkAgain}
              />
            </>
          )}
          {paid ? (
            <Button kind="text" label="See the receipt" onPress={() => leave("/billing?tab=invoices")} />
          ) : status === "amount_mismatch" ? null : (
            <Button
              kind="text"
              label={checking ? "Back to wallet, tell me when it's done" : "Back to wallet"}
              onPress={() => leave("/billing")}
            />
          )}
        </View>
      }
    >
      <View style={{ alignItems: "center", gap: 16, paddingTop: 32 }}>
        <Badge
          icon={paid ? "check" : stopped ? "x" : checking ? "smartphone" : "clock"}
          tone={paid ? "good" : stopped ? "bad" : "review"}
          spinning={checking}
        />
        <View style={{ gap: 8 }} accessibilityLiveRegion="polite">
          <Text style={{ ...type.title, fontSize: 28, lineHeight: 32, textAlign: "center" }} accessibilityRole="header">
            {copy.title}
          </Text>
          <Text style={{ ...type.body, fontSize: 16, color: ui.muted, textAlign: "center" }}>{copy.body}</Text>
        </View>
        {kes !== null ? <BigAmount value={kes} /> : null}
      </View>

      {paid && view ? (
        <Card flush>
          <Divided>
            <InfoRow label="Date" value={view.paidAt ? formatDate(view.paidAt) : "—"} />
            <InfoRow label="Reference" value={view.reference} />
            <InfoRow label="Method" value={view.channel ? (PAYMENT_CHANNELS[view.channel] ?? view.channel.replace(/_/g, " ")) : "—"} />
            <InfoRow label="Invoice" value={view.invoiceNumber ?? "—"} />
            <InfoRow label="For" value={view.campaignId ? "Campaign payment" : "Wallet top-up"} />
          </Divided>
        </Card>
      ) : status === "pending" ? (
        <Card style={{ gap: 12 }}>
          <Step label="Payment started" state="done" />
          <Step label="Checking with Paystack" state="current" />
          <Step label="Added to your wallet" state="todo" />
        </Card>
      ) : null}
      {retry.error ? <LoadError message={formatCampaignError(retry.error)} /> : null}
    </Screen>
  )
}
