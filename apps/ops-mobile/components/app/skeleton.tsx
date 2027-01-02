import { Bone, BoneText, Card, Screen, Skeleton, radii } from "@workspace/mobile-ui"
import { View } from "react-native"

/** Stands in for `ListRow`: who, one or two lines about them, then a status and when. */
export function SkeletonListRows({
  count = 7,
  lead = "person",
  lines = 3,
  end = "status",
}: {
  count?: number
  lead?: "person" | "company" | "none"
  lines?: 2 | 3
  end?: "status" | "time" | "chevron" | "none"
}) {
  return (
    <Skeleton>
      {Array.from({ length: count }, (_, i) => (
        <View key={i} style={{ flexDirection: "row", alignItems: "center", gap: 12, paddingHorizontal: 14, paddingVertical: 10, minHeight: 56 }}>
          {lead === "none" ? null : <Bone w={36} h={36} r={lead === "person" ? 18 : radii.tile} />}
          <View style={{ flex: 1, gap: 1 }}>
            <BoneText w={i % 2 ? "56%" : "72%"} />
            <BoneText w={i % 3 ? "64%" : "48%"} line={18} />
            {lines === 3 ? <BoneText w={i % 2 ? "44%" : "58%"} line={18} /> : null}
          </View>
          {end === "status" ? (
            <View style={{ alignItems: "flex-end", gap: 6 }}>
              <Bone w={68} h={22} />
              <Bone w={40} h={11} r={4} />
            </View>
          ) : null}
          {end === "time" ? <Bone w={40} h={11} r={4} /> : null}
          {end === "chevron" ? <Bone w={12} h={12} r={4} /> : null}
        </View>
      ))}
    </Skeleton>
  )
}

/** The month, the line about it, then drivers each with an amount to type: the payout run. */
export function SkeletonPayoutRun() {
  return (
    <Screen>
      <Skeleton style={{ gap: 12 }}>
        <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", minHeight: 44 }}>
          <Bone w={36} h={36} r={radii.compact} />
          <BoneText w={132} line={23} />
          <Bone w={36} h={36} r={radii.compact} />
        </View>
        <View>
          <BoneText w="96%" line={18} />
          <BoneText w="88%" line={18} />
          <BoneText w="42%" line={18} />
        </View>
        <Card flush>
          {[0, 1, 2, 3, 4, 5].map((i) => (
            <View key={i} style={{ flexDirection: "row", alignItems: "center", gap: 12, paddingHorizontal: 14, paddingVertical: 8, minHeight: 64 }}>
              <View style={{ flex: 1, gap: 1 }}>
                <BoneText w={i % 2 ? "52%" : "66%"} />
                <BoneText w="44%" line={18} />
              </View>
              <Bone w={112} h={48} r={radii.button} />
            </View>
          ))}
        </Card>
      </Skeleton>
    </Screen>
  )
}

/** Who wrote in, the case's controls, the conversation, then the reply box: a support case. */
export function SkeletonConversation() {
  return (
    <Screen
      footer={
        <Skeleton style={{ flex: 1, gap: 10 }}>
          <Bone w={176} h={36} r={radii.compact} />
          <Bone h={48} r={radii.button} />
        </Skeleton>
      }
    >
      <Skeleton style={{ gap: 12 }}>
        <View style={{ flexDirection: "row", alignItems: "center", gap: 12, minHeight: 40 }}>
          <Bone w={36} h={36} r={18} />
          <View style={{ flex: 1, gap: 1 }}>
            <BoneText w="46%" />
            <BoneText w="70%" line={18} />
          </View>
          <Bone w={36} h={36} r={radii.compact} />
        </View>
        <View style={{ flexDirection: "row", gap: 8 }}>
          <Bone w={122} h={32} r={radii.compact} />
          <Bone w={78} h={32} r={radii.compact} />
          <Bone w={104} h={32} r={radii.compact} />
        </View>
        <Bone w="78%" h={84} r={radii.card} />
        <Bone w="66%" h={62} r={radii.card} style={{ alignSelf: "flex-end" }} />
        <Bone w="54%" h={44} r={radii.card} />
      </Skeleton>
    </Screen>
  )
}

/** The alert, then the driver, their note and the updates, with the actions pinned: an SOS. */
export function SkeletonIncident() {
  return (
    <Screen
      footer={
        <Skeleton style={{ flex: 1, flexDirection: "row", gap: 10 }}>
          {[0, 1, 2].map((i) => (
            <Bone key={i} w="auto" h={44} r={radii.compact} style={{ flex: 1 }} />
          ))}
        </Skeleton>
      }
    >
      <Skeleton style={{ gap: 12 }}>
        <Bone h={96} r={radii.card} />
        <Card>
          <View style={{ flexDirection: "row", alignItems: "center", gap: 12 }}>
            <Bone w={40} h={40} r={20} />
            <View style={{ flex: 1, gap: 1 }}>
              <BoneText w="52%" />
              <BoneText w="38%" line={18} />
            </View>
          </View>
          <View style={{ flexDirection: "row", gap: 8 }}>
            <Bone w="auto" h={36} r={radii.compact} style={{ flex: 1 }} />
            <Bone w="auto" h={36} r={radii.compact} style={{ flex: 1 }} />
          </View>
        </Card>
        <Card>
          <BoneText w="30%" line={18} />
          <BoneText w="88%" line={22} />
          <BoneText w="56%" line={22} />
        </Card>
      </Skeleton>
    </Screen>
  )
}

/** Who or what, its buttons, then cards of labelled values: `EntityDetail`. */
export function SkeletonDetailRecord({ sections = [3, 5], actions = 2 }: { sections?: number[]; actions?: number }) {
  return (
    <Screen>
      <Skeleton style={{ gap: 12 }}>
        <View style={{ flexDirection: "row", gap: 12 }}>
          <Bone w={48} h={48} r={radii.tile} />
          <View style={{ flex: 1, gap: 6 }}>
            <BoneText w="72%" line={26} />
            <Bone w={76} h={22} />
          </View>
          {Array.from({ length: actions }, (_, i) => (
            <Bone key={i} w={36} h={36} r={radii.compact} />
          ))}
        </View>
        {sections.map((fields, i) => (
          <Card key={i} flush>
            <View style={{ paddingHorizontal: 14, paddingTop: 14, paddingBottom: 6 }}>
              <BoneText w={92} />
            </View>
            {Array.from({ length: fields }, (_, j) => (
              <View key={j} style={{ paddingHorizontal: 14, paddingVertical: 10, minHeight: 56, gap: 3 }}>
                <BoneText w={64 + (j % 3) * 14} line={16} />
                <BoneText w={j % 2 ? "46%" : "62%"} />
              </View>
            ))}
          </Card>
        ))}
      </Skeleton>
    </Screen>
  )
}

/** Artwork, thumbnails, the name and its pills, the facts, then the decision buttons: a campaign to review. */
export function SkeletonReview() {
  return (
    <Screen
      footer={
        <Skeleton style={{ flexDirection: "row", gap: 10 }}>
          <Bone w={78} h={44} r={radii.compact} />
          <Bone w="auto" h={44} r={radii.compact} style={{ flex: 1 }} />
          <Bone w={92} h={44} r={radii.compact} />
        </Skeleton>
      }
    >
      <Skeleton style={{ gap: 12 }}>
        <Bone h={188} r={radii.card} />
        <View style={{ flexDirection: "row", gap: 8 }}>
          {[0, 1, 2].map((i) => (
            <Bone key={i} w={56} h={56} r={radii.compact} />
          ))}
        </View>
        <Bone w={190} h={26} />
        <View style={{ gap: 6 }}>
          <BoneText w="64%" line={26} />
          <BoneText w="78%" line={18} />
          <View style={{ flexDirection: "row", gap: 8 }}>
            <Bone w={76} h={26} />
            <Bone w={168} h={26} />
          </View>
        </View>
        <Card flush>
          {[0, 1, 2, 3, 4].map((i) => (
            <View key={i} style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingHorizontal: 14, minHeight: 48 }}>
              <BoneText w={64 + (i % 3) * 10} />
              <BoneText w={i % 2 ? 112 : 88} />
            </View>
          ))}
        </Card>
      </Skeleton>
    </Screen>
  )
}

/** What's owed, the status beside Share PDF, the facts, then the items: a quote or invoice. */
export function SkeletonDocument() {
  return (
    <Screen>
      <Skeleton style={{ gap: 12 }}>
        <Bone h={118} r={radii.card} />
        <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between" }}>
          <Bone w={73} h={26} />
          <Bone w={122} h={36} r={radii.compact} />
        </View>
        {[6, 3].map((rows) => (
          <Card key={rows} flush>
            {Array.from({ length: rows }, (_, i) => (
              <View key={i} style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingHorizontal: 14, minHeight: 49 }}>
                <BoneText w={56 + (i % 3) * 12} />
                <BoneText w={i % 2 ? 128 : 92} />
              </View>
            ))}
          </Card>
        ))}
      </Skeleton>
    </Screen>
  )
}

/** Labelled inputs under their section names, and the save button: `EntityFormScreen`. */
export function SkeletonFormRecord() {
  return (
    <Screen
      footer={
        <Skeleton style={{ flex: 1 }}>
          <Bone h={48} r={radii.button} />
        </Skeleton>
      }
    >
      <Skeleton style={{ gap: 14 }}>
        {[3, 3].map((fields, i) => (
          <View key={i} style={{ gap: 14 }}>
            <Bone w={84} h={11} style={{ marginTop: 10 }} />
            {Array.from({ length: fields }, (_, j) => (
              <View key={j} style={{ gap: 6 }}>
                <BoneText w={84 + j * 16} line={18} />
                <Bone h={48} r={radii.button} />
              </View>
            ))}
          </View>
        ))}
      </Skeleton>
    </Screen>
  )
}

/** Media Manager tiles, two to a row. */
export function SkeletonMediaGrid({ count = 6 }: { count?: number }) {
  return (
    <Skeleton style={{ flexDirection: "row", flexWrap: "wrap", gap: 12 }}>
      {Array.from({ length: count }, (_, i) => (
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
      {Array.from({ length: count }, (_, i) => (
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
