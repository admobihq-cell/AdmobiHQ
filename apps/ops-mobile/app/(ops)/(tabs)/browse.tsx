import { useQuery } from "@tanstack/react-query"
import { Card, Divided, EmptyState, Icon, Row, Screen, SkeletonRows, Text, type as typeScale, useUi } from "@workspace/mobile-ui"
import { opsAllows, opsScreenRule } from "@workspace/ops-contracts"
import { useRouter } from "expo-router"
import { View } from "react-native"

import { SectionLabel } from "@/components/app/section-label"
import { useCan, useOpsAccess, useOpsClient } from "@/lib/ops-client"
import { SECTION_GROUPS } from "@/lib/sections"

/** Every section this person may open that isn't already one of their tabs' own screens. */
export default function BrowseScreen() {
  const router = useRouter()
  const client = useOpsClient()
  const access = useOpsAccess()
  const can = useCan()
  const waiting = useQuery({
    queryKey: ["driver-applications", "waiting"],
    queryFn: async () => (await client.driverApplications.list({ status: "submitted", pageSize: 1 })).total,
    enabled: can(["driver_applications"]),
  }).data

  const groups = SECTION_GROUPS.map((group) => ({
    ...group,
    sections: group.sections.filter((s) => opsAllows(access, opsScreenRule(s.route))),
  })).filter((group) => group.sections.length > 0)

  return (
    <Screen>
      {access.loading ? (
        <Card flush>
          <SkeletonRows count={6} detail={false} />
        </Card>
      ) : groups.length === 0 ? (
        <EmptyState icon="lock" title="Nothing to browse yet" detail="Your role doesn't include any sections. An admin can change that under Team." />
      ) : null}
      {groups.map((group) => (
        <View key={group.title} style={{ gap: 8 }}>
          <SectionLabel title={group.title} />
          <Card flush>
            <Divided inset={62}>
              {group.sections.map((section) => (
                <Row
                  key={section.route}
                  icon={section.icon}
                  title={section.label}
                  trailing={section.route === "driver-applications" && waiting ? <Waiting count={waiting} /> : undefined}
                  onPress={() => router.push(`/(ops)/${section.route}` as never)}
                />
              ))}
            </Divided>
          </Card>
        </View>
      ))}
    </Screen>
  )
}

function Waiting({ count }: { count: number }) {
  const ui = useUi()
  return (
    <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
      <Text style={{ ...typeScale.meta, fontWeight: "600", color: ui.bad }}>{count} waiting</Text>
      <Icon name="chevron-right" size={18} color={ui.faint} />
    </View>
  )
}
