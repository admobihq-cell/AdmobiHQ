import { useQuery } from "@tanstack/react-query"
import { Card, Divided, EmptyState, IconButton, LoadError, Row, Screen, SkeletonRows, TourTarget } from "@workspace/mobile-ui"
import { useRouter } from "expo-router"
import { View } from "react-native"

import { ListExportButton } from "@/components/app/export-button"
import { TeamTabs } from "@/components/team/team-tabs"
import { formatOpsError } from "@/lib/format-error"
import { API_URL, useOpsClient } from "@/lib/ops-client"
import { usePageHeader } from "@/lib/page-header"

const plural = (n: number, one: string) => `${n} ${one}${n === 1 ? "" : "s"}`

export default function RolesScreen() {
  usePageHeader("Team")
  const router = useRouter()
  const client = useOpsClient()
  const query = useQuery({ queryKey: ["roles"], queryFn: () => client.roles.list() })
  const roles = query.data?.items ?? []
  return (
    <Screen refreshing={query.isRefetching} onRefresh={() => void query.refetch()}>
      <TourTarget id="roles-tools" style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
        <View style={{ flex: 1 }}>
          <TeamTabs active="roles" />
        </View>
        <ListExportButton
          entity="admin"
          title="Roles"
          rows={roles}
          columns={[
            { header: "Role", value: (r) => r.name },
            { header: "Members", value: (r) => r.memberCount },
            { header: "Permissions", value: (r) => r.permissions.join(", ") },
          ]}
        />
        <IconButton icon="plus" label="Add a role" tone="ink" size={44} onPress={() => router.push("/(ops)/team/roles/new")} />
      </TourTarget>
      {query.error && !query.data ? (
        <LoadError message={formatOpsError(query.error, API_URL)} onRetry={() => void query.refetch()} />
      ) : (
        <Card flush>
          {!query.data ? (
            <SkeletonRows count={4} />
          ) : roles.length === 0 ? (
            <EmptyState icon="shield" title="No roles yet" detail="A role decides which sections its members can open." />
          ) : (
            <Divided inset={62}>
              {roles.map((role) => (
                <Row
                  key={role.id}
                  icon="shield"
                  title={role.name}
                  detail={`${plural(role.permissions.length, "section")} · ${plural(role.memberCount, "member")}`}
                  onPress={() => router.push(`/(ops)/team/roles/${role.id}`)}
                />
              ))}
            </Divided>
          )}
        </Card>
      )}
    </Screen>
  )
}
