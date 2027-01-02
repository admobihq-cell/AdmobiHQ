import { Card, Chip, Divided, EmptyState, IconTile, LoadError, Row, Screen, SkeletonRows, Text, type as typeScale, useUi } from "@workspace/mobile-ui"
import { useFocusEffect } from "expo-router"
import { useCallback, useState } from "react"
import { ScrollView, View } from "react-native"

import { SectionLabel } from "@/components/app/section-label"
import { formatOpsError } from "@/lib/format-error"
import { useOpenHref } from "@/lib/open-href"
import { API_URL, useCan } from "@/lib/ops-client"
import { usePageHeader } from "@/lib/page-header"
import { ago } from "@/lib/respond"
import { useActionQueue } from "@/lib/use-action-queue"
import { useNeedsYou, type NeedGroup } from "@/lib/use-needs-you"

const SHOWN = 3
const SECTIONS: { title: string; has: (g: NeedGroup) => boolean }[] = [
  { title: "Now", has: (g) => g.key === "sos" || g.key === "failed" || g.key === "jobs" },
  { title: "To review", has: (g) => g.area === "Review" },
  { title: "Respond", has: (g) => g.key === "cases" },
  { title: "Money", has: (g) => g.area === "Money" && g.info === true },
  { title: "New enquiries", has: (g) => g.area === "New" },
]

/** Everything waiting on this person, item by item. The bell opens it. */
export default function NeedsYouScreen() {
  usePageHeader("Needs you")
  const open = useOpenHref()
  const can = useCan()
  const needs = useNeedsYou()
  const atRisk = useActionQueue(can(["campaigns"])).data?.find((item) => item.href.includes("tab=delivery"))
  const [area, setArea] = useState<NeedGroup["area"] | null>(null)
  const { refetch } = needs

  // Counts go stale the moment someone acts on one, so coming back asks again.
  useFocusEffect(
    useCallback(() => {
      refetch()
      // eslint-disable-next-line react-hooks/exhaustive-deps -- on focus only; refetch is new every render
    }, []),
  )

  const counted = needs.groups.filter((g) => !g.info)
  const areas = [...new Set(counted.map((g) => g.area))]
  const shown = area ? needs.groups.filter((g) => g.area === area) : needs.groups
  const total = (a: NeedGroup["area"]) => counted.filter((g) => g.area === a).reduce((sum, g) => sum + g.count, 0)

  return (
    <Screen onRefresh={refetch} refreshing={needs.refreshing}>
      {areas.length > 1 ? (
        <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ flexGrow: 0 }} contentContainerStyle={{ gap: 8 }}>
          <Chip label={`All · ${needs.total}`} selected={area === null} onPress={() => setArea(null)} />
          {areas.map((a) => (
            <Chip key={a} label={`${a} · ${total(a)}`} selected={area === a} onPress={() => setArea(a)} />
          ))}
        </ScrollView>
      ) : null}
      {needs.error ? <LoadError message={formatOpsError(needs.error, API_URL)} onRetry={refetch} /> : null}
      {needs.loading && needs.total === 0 ? (
        <Card flush>
          <SkeletonRows count={5} end="time" />
        </Card>
      ) : needs.groups.length === 0 && !needs.error && !atRisk ? (
        <EmptyState icon="check" title="Nothing needs you" detail="Reviews, applications, cases and payouts that need someone show up here." />
      ) : null}
      {SECTIONS.map(({ title, has }) => {
        const groups = shown.filter(has)
        if (groups.length === 0) return null
        return (
          <View key={title} style={{ gap: 8 }}>
            <SectionLabel title={title} />
            <Card flush>
              <Divided inset={62}>
                {groups.flatMap((group) => {
                  if (group.items.length === 0) return [<Row key={group.key} icon={group.icon} tone={group.tone} title={group.title} detail={group.summary} onPress={() => open(group.href)} />]
                  const items = group.items.slice(0, SHOWN)
                  const more = group.count - items.length
                  return [
                    ...items.map((item) => (
                      <Row
                        key={item.key}
                        tile={<IconTile icon={group.icon} tone={group.tone} />}
                        title={item.title}
                        detail={item.detail}
                        detailTone={group.key === "sos" ? "bad" : undefined}
                        trailing={item.at ? <Time iso={item.at} /> : undefined}
                        onPress={() => open(item.href)}
                      />
                    )),
                    more > 0 ? <Row key={`${group.key}-more`} title={`Show ${more} more`} onPress={() => open(group.href)} /> : null,
                  ]
                })}
              </Divided>
            </Card>
          </View>
        )
      })}
      {atRisk && (area === null || area === "Review") ? (
        <View style={{ gap: 8 }}>
          <SectionLabel title="Worth a look" />
          <Card flush>
            <Row icon="activity" tone="review" title={`${atRisk.count} ${atRisk.count === 1 ? "campaign" : "campaigns"} at risk`} detail={atRisk.meta} onPress={() => open(atRisk.href)} />
          </Card>
        </View>
      ) : null}
    </Screen>
  )
}

function Time({ iso }: { iso: string }) {
  const ui = useUi()
  return <Text style={{ ...typeScale.meta, color: ui.muted }}>{ago(iso)}</Text>
}
