import { useQuery } from "@tanstack/react-query"
import { useFocusEffect, useRouter } from "expo-router"
import { useCallback } from "react"
import { Pressable, View } from "react-native"
import {
  Button,
  Card,
  CardHeader,
  Divided,
  EmptyState,
  Icon,
  LoadError,
  Screen,
  SkeletonRequests,
  Text,
  TourTarget,
  type,
  useUi,
} from "@workspace/mobile-ui"

import { SosWhileRestricted } from "@/components/account-gate"
import { SupportStatusPill, shortWhen } from "@/components/support/support-ui"
import { useTokenGetter } from "@/lib/auth/use-token-getter"
import { listMySupportCases } from "@/lib/support"

export default function SupportScreen() {
  const ui = useUi()
  const router = useRouter()
  const getToken = useTokenGetter()
  const cases = useQuery({
    queryKey: ["driver-support-cases"],
    queryFn: async () => listMySupportCases(await getToken()),
  })
  const { refetch } = cases
  useFocusEffect(
    useCallback(() => {
      void refetch()
    }, [refetch]),
  )

  return (
    <Screen
      refreshing={cases.isRefetching}
      onRefresh={() => void refetch()}
      footer={
        <TourTarget id="support-new" style={{ flex: 1 }}>
          <Button icon="plus" label="New request" onPress={() => router.push("/settings/support/new")} />
        </TourTarget>
      }
    >
      <SosWhileRestricted />
      <Text style={{ ...type.body, color: ui.muted }}>
        Ask the Admobi team anything about your payouts, screen or account. Replies show up here and in your updates.
      </Text>
      {cases.isError && !cases.data ? (
        <LoadError message={cases.error.message} onRetry={() => void refetch()} />
      ) : cases.isPending ? (
        <Card flush>
          <SkeletonRequests />
        </Card>
      ) : cases.data.length ? (
        <Card flush>
          <CardHeader title="Your requests" />
          <Divided inset={14}>
            {cases.data.map((c) => (
              <Pressable
                key={c.id}
                onPress={() => router.push(`/settings/support/${c.id}`)}
                accessibilityRole="button"
                style={({ pressed }) => ({
                  flexDirection: "row",
                  alignItems: "center",
                  gap: 12,
                  padding: 14,
                  backgroundColor: pressed ? ui.fill : "transparent",
                })}
              >
                <View style={{ flex: 1, gap: 4 }}>
                  <Text style={type.row}>{c.subject}</Text>
                  <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
                    <SupportStatusPill status={c.status} />
                    <Text style={{ ...type.meta, color: ui.muted }}>{shortWhen(c.updated_at)}</Text>
                  </View>
                </View>
                <Icon name="chevron-right" size={18} color={ui.muted} />
              </Pressable>
            ))}
          </Divided>
        </Card>
      ) : (
        <Card>
          <EmptyState icon="message-circle" title="No requests yet" detail="Send one and we'll answer here." />
        </Card>
      )}
    </Screen>
  )
}
