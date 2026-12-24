import { View } from "react-native"
import {
  Bone,
  BoneText,
  Card,
  CardHeader,
  EDGE,
  Screen,
  Skeleton,
  SkeletonAmount,
  SkeletonBars,
  SkeletonChart,
  SkeletonChips,
  SkeletonInfoRows,
  SkeletonRows,
  TabHeader,
  radii,
} from "@workspace/mobile-ui"

import { PlainBand } from "@/components/payouts/plain-band"

/** Placeholders for the shapes only this app has. The shared ones are in packages/mobile-ui/src/skeleton.tsx. */

const times = (count: number) => Array.from({ length: count }, (_, i) => i)

function Actions({ count }: { count: number }) {
  return (
    <Skeleton style={{ flexDirection: "row", gap: 8 }}>
      {times(count).map((i) => (
        <View key={i} style={{ flex: 1, alignItems: "center", gap: 8 }}>
          <Bone w={56} h={56} r={radii.button} />
          <BoneText w={72} line={18} />
        </View>
      ))}
    </Skeleton>
  )
}

/** Home's band before the payouts arrive: month, amount, sentence, the three stages, the button and the shortcuts. */
export function SkeletonPayoutBand() {
  return (
    <>
      <View style={{ gap: 8 }}>
        <Skeleton style={{ alignItems: "center" }}>
          <BoneText w={176} line={19} />
        </Skeleton>
        <SkeletonAmount />
        <Skeleton style={{ alignItems: "center" }}>
          <BoneText w={212} line={22} />
        </Skeleton>
      </View>
      <Skeleton style={{ gap: 18 }}>
        <View style={{ flexDirection: "row", gap: 6 }}>
          {times(3).map((i) => (
            <View key={i} style={{ flex: 1, gap: 6 }}>
              <Bone h={6} r={3} />
              <BoneText w={44} line={18} />
            </View>
          ))}
        </View>
        <Bone h={56} r={radii.button} />
      </Skeleton>
      <Actions count={3} />
    </>
  )
}

export function SkeletonRecentPayouts() {
  return (
    <Card flush>
      <CardHeader title="Recent payouts" />
      <SkeletonRows count={3} end="amount" />
    </Card>
  )
}

/** Earnings under its title: the year's total, the shortcuts, the months, then the list. */
export function SkeletonEarnings() {
  return (
    <>
      <View style={{ gap: 8 }}>
        <Skeleton style={{ alignItems: "center" }}>
          <BoneText w={134} line={19} />
        </Skeleton>
        <SkeletonAmount />
      </View>
      <View style={{ width: 260, alignSelf: "center" }}>
        <Actions count={2} />
      </View>
      <Card>
        <Skeleton>
          <BoneText w="86%" line={22} />
        </Skeleton>
        <SkeletonChart height={118} />
      </Card>
      <Card flush>
        <View style={{ padding: 14, paddingBottom: 6 }}>
          <SkeletonChips widths={[62, 76, 108]} />
        </View>
        <SkeletonRows count={4} end="amount" />
      </Card>
    </>
  )
}

/** The driver's own details: a card of facts and the way to change them. */
export function SkeletonProfile() {
  return (
    <>
      <Card flush>
        <SkeletonRows count={1} />
      </Card>
      <Card flush>
        <SkeletonInfoRows count={5} />
      </Card>
    </>
  )
}

/** An SOS report: its type, state and times. */
export function SkeletonReportCard() {
  return (
    <Card>
      <Skeleton style={{ gap: 10 }}>
        <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between" }}>
          <BoneText w={118} line={26} />
          <Bone w={96} h={26} />
        </View>
        <BoneText w="80%" line={22} />
        <BoneText w="46%" line={18} />
      </Skeleton>
    </Card>
  )
}

/** Whole screens, for the moment before we know whether the driver is approved. */

export function HomeLoading() {
  return (
    <Screen flush>
      <PlainBand>
        <Skeleton style={{ flexDirection: "row", alignItems: "center", gap: 12 }}>
          <Bone w={44} h={44} r={22} />
          <View style={{ flex: 1 }}>
            <BoneText w={92} line={18} />
            <BoneText w={76} line={24} />
          </View>
          <Bone w={48} h={48} r={radii.button} />
          <Bone w={48} h={48} r={radii.button} />
        </Skeleton>
        <SkeletonPayoutBand />
      </PlainBand>
      <View style={{ paddingHorizontal: EDGE }}>
        <SkeletonRecentPayouts />
      </View>
    </Screen>
  )
}

export function EarningsLoading() {
  return (
    <Screen header={<TabHeader title="Earnings" />}>
      <SkeletonEarnings />
    </Screen>
  )
}

export function RoutesLoading() {
  return (
    <Screen
      header={
        <>
          <TabHeader title="Routes" />
          <View style={{ height: 250 }}>
            <View style={{ paddingHorizontal: EDGE, paddingBottom: 10 }}>
              <SkeletonChips widths={[66, 78, 46]} />
            </View>
            <Skeleton>
              <Bone h={200} r={0} />
            </Skeleton>
          </View>
        </>
      }
    >
      <Card>
        <SkeletonBars count={4} />
      </Card>
    </Screen>
  )
}

export function DeliveriesLoading() {
  return (
    <Screen header={<TabHeader title="Deliveries" />}>
      {times(2).map((i) => (
        <Card key={i}>
          <Skeleton style={{ gap: 10 }}>
            <BoneText w={64} line={18} />
            <BoneText w={104} line={26} />
            <BoneText w="62%" line={38} />
            <BoneText w="54%" line={38} />
            <Bone h={44} r={radii.button} />
          </Skeleton>
        </Card>
      ))}
    </Screen>
  )
}

export function ReportsLoading() {
  return (
    <Screen>
      <SkeletonChips widths={[96, 92, 104]} />
      <Card>
        <Skeleton style={{ gap: 8 }}>
          <BoneText w={42} line={23} />
          <BoneText w={168} line={18} />
          <BoneText w={128} line={31} />
        </Skeleton>
      </Card>
      <Card>
        <SkeletonBars />
      </Card>
      <Card flush>
        <SkeletonInfoRows />
      </Card>
    </Screen>
  )
}
