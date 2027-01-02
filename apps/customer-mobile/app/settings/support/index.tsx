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

import { SupportStatusPill, caseFacts, isSettled, shortWhen } from "@/components/support/support-ui"
import { useTokenGetter } from "@/lib/auth/use-token-getter"
import { listMySupportCases, type SupportCase } from "@/lib/support"

function CaseList({ title, detail, cases }: { title: string; detail?: string; cases: SupportCase[] }) {
  const ui = useUi()
  const router = useRouter()
  if (cases.length === 0) return null
  return (
    <Card flush>
      <CardHeader title={title} detail={detail} />
      <Divided inset={14}>
        {cases.map((c) => (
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
              <Text style={{ ...type.meta, color: ui.muted }}>{caseFacts(c)}</Text>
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
  )
}

export default function SupportScreen() {
  const ui = useUi()
  const router = useRouter()
  const getToken = useTokenGetter()
  const cases = useQuery({
    queryKey: ["customer-support-cases"],
    queryFn: async () => listMySupportCases(await getToken()),
  })
  const { refetch } = cases
  const newest = [...(cases.data ?? [])].sort((a, b) => b.updated_at.localeCompare(a.updated_at))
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
      <Text style={{ ...type.body, color: ui.muted }}>
        Ask us anything about your campaigns, artwork or payments. Replies show up here and in your notifications.
      </Text>
      {cases.isError && !cases.data ? (
        <LoadError message={cases.error.message} onRetry={() => void refetch()} />
      ) : cases.isPending ? (
        <Card flush>
          <SkeletonRequests />
        </Card>
      ) : cases.data.length ? (
        <>
          <CaseList title="Open" cases={newest.filter((c) => !isSettled(c.status))} />
          <CaseList title="Closed" detail="Replying reopens one" cases={newest.filter((c) => isSettled(c.status))} />
        </>
      ) : (
        <Card>
          <EmptyState icon="message-circle" title="No requests yet" detail="Send one and we'll answer here." />
        </Card>
      )}
    </Screen>
  )
}
