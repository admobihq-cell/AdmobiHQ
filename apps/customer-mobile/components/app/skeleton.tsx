import { View } from "react-native"
import { Bone, BoneText, Card, GAP, Skeleton, SkeletonChart, SkeletonChips, SkeletonInfoRows, SkeletonStats, radii } from "@workspace/mobile-ui"

/** Placeholders for the shapes only this app has. The shared ones are in packages/mobile-ui/src/skeleton.tsx. */

const times = (count: number) => Array.from({ length: count }, (_, i) => i)

/** Campaign cards: name and place beside a pill, then the dates and the budget. */
export function SkeletonCampaignCards({ count = 4 }: { count?: number }) {
  return (
    <>
      {times(count).map((i) => (
        <Card key={i}>
          <Skeleton style={{ gap: 12 }}>
            <View style={{ flexDirection: "row", alignItems: "flex-start", gap: 12 }}>
              <View style={{ flex: 1, gap: 3 }}>
                <BoneText w={i % 2 ? "58%" : "74%"} line={22} />
                <BoneText w="46%" line={18} />
              </View>
              <Bone w={72} h={26} />
            </View>
            <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between" }}>
              <BoneText w={130} line={21} />
              <Bone w={84} h={13} r={4} />
            </View>
          </Skeleton>
        </Card>
      ))}
    </>
  )
}

/** One campaign: pill, title and a sentence, the journey with dates and budget, then its details. */
export function SkeletonCampaignDetail() {
  return (
    <>
      <Skeleton style={{ gap: 8 }}>
        <Bone w={84} h={26} />
        <BoneText w="78%" line={34} />
        <BoneText w="92%" line={22} />
      </Skeleton>
      <Card>
        <Skeleton style={{ gap: 14 }}>
          <View style={{ flexDirection: "row", gap: 6 }}>
            {times(4).map((i) => (
              <View key={i} style={{ flex: 1, gap: 8 }}>
                <Bone h={6} r={3} />
                <BoneText w="70%" line={16} />
              </View>
            ))}
          </View>
          <View style={{ flexDirection: "row", justifyContent: "space-between" }}>
            <View style={{ gap: 2 }}>
              <BoneText w={90} line={18} />
              <BoneText w={132} line={22} />
            </View>
            <View style={{ gap: 2, alignItems: "flex-end" }}>
              <BoneText w={104} line={18} />
              <BoneText w={120} line={28} />
            </View>
          </View>
        </Skeleton>
      </Card>
      <Card flush>
        <SkeletonInfoRows count={5} />
      </Card>
    </>
  )
}

/** The month calendar: arrows and month, the view chips, then five weeks. */
export function SkeletonCalendar() {
  return (
    <Skeleton style={{ gap: 8 }}>
      <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between" }}>
        <Bone w={44} h={44} r={radii.button} />
        <Bone w={136} h={18} r={4} />
        <Bone w={44} h={44} r={radii.button} />
        <Bone w={72} h={44} r={radii.button} />
      </View>
      <View style={{ flexDirection: "row", gap: 8 }}>
        {[72, 64, 58, 84].map((w) => (
          <Bone key={w} w={w} h={40} r={radii.tile} />
        ))}
      </View>
      <Card flush>
        {times(5).map((week) => (
          <View key={week} style={{ flexDirection: "row", height: 80, paddingTop: 6 }}>
            {times(7).map((day) => (
              <View key={day} style={{ flex: 1, alignItems: "center" }}>
                <Bone w={18} h={12} r={4} />
              </View>
            ))}
          </View>
        ))}
      </Card>
    </Skeleton>
  )
}

/** Media library tiles, two to a row. */
export function SkeletonMediaGrid({ count = 6 }: { count?: number }) {
  return (
    <Skeleton style={{ flexDirection: "row", flexWrap: "wrap", gap: 12 }}>
      {times(count).map((i) => (
        <View key={i} style={{ width: "48%", gap: 6 }}>
          <Bone h={112} r={radii.card} />
          <BoneText w="80%" line={19} />
          <BoneText w="52%" line={18} />
        </View>
      ))}
    </Skeleton>
  )
}

/** Files to choose from: a wide thumbnail, name and size, and the button under them. */
export function SkeletonMediaChoices({ count = 3 }: { count?: number }) {
  return (
    <>
      {times(count).map((i) => (
        <Card key={i}>
          <Skeleton style={{ gap: 10 }}>
            <View style={{ flexDirection: "row", alignItems: "center", gap: 12 }}>
              <Bone w={96} h={56} r={radii.tile} />
              <View style={{ flex: 1, gap: 4 }}>
                <BoneText w="80%" />
                <BoneText w="46%" line={18} />
              </View>
            </View>
            <Bone h={44} r={radii.button} />
          </Skeleton>
        </Card>
      ))}
    </>
  )
}

function ChartPanel() {
  return (
    <Card>
      <Skeleton style={{ gap: 4 }}>
        <BoneText w="52%" line={23} />
        <BoneText w="76%" line={18} />
      </Skeleton>
      <SkeletonChart />
    </Card>
  )
}

/** A report tab, in the order that tab shows things. */
export function SkeletonReport({ tab }: { tab: string }) {
  if (tab === "campaigns") return <SkeletonCampaignCards count={3} />
  const figures = <SkeletonStats count={tab === "overview" ? 4 : 6} />
  if (tab === "delivery") return <>{figures}<ChartPanel /></>
  if (tab === "audience") return <><ChartPanel /><ChartPanel /></>
  return <><ChartPanel />{figures}</>
}

/** One campaign's report: name and facts, the period, its progress, then the figures. */
export function SkeletonCampaignReport() {
  return (
    <>
      <Skeleton style={{ gap: 6 }}>
        <BoneText w="70%" line={31} />
        <BoneText w="90%" line={22} />
      </Skeleton>
      <SkeletonChips />
      <Card>
        <Skeleton style={{ gap: 10 }}>
          <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between" }}>
            <BoneText w={82} line={23} />
            <Bone w={78} h={26} />
          </View>
          <Bone h={6} r={3} />
          <BoneText w="84%" line={18} />
        </Skeleton>
      </Card>
      <SkeletonStats />
    </>
  )
}

/** The map's panel: what's shown, then the layers to switch on. */
export function SkeletonMapPanel() {
  return (
    <Skeleton style={{ gap: GAP }}>
      <View style={{ gap: 2 }}>
        <BoneText w="54%" line={26} />
        <BoneText w="38%" line={18} />
      </View>
      <View style={{ flexDirection: "row", gap: 8 }}>
        {[72, 80, 118].map((w) => (
          <Bone key={w} w={w} h={40} r={radii.button} />
        ))}
      </View>
    </Skeleton>
  )
}

/** The invitation's emblem and its sentence. The facts under it are `SkeletonInfoRows`. */
export function SkeletonInvitation() {
  return (
    <Skeleton style={{ alignItems: "center", gap: 10, alignSelf: "stretch" }}>
      <Bone w={88} h={88} r={16} style={{ marginBottom: 8 }} />
      <BoneText w="80%" line={31} />
      <BoneText w="64%" line={22} />
    </Skeleton>
  )
}
