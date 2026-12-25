import { useAuth, useUser } from "@clerk/clerk-expo"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { Button, Card, CardHeader, Divided, LoadError, Pill, Row, SkeletonRows } from "@workspace/mobile-ui"
import { formatRelativeTime } from "@workspace/ops-contracts"
import { Alert } from "react-native"

type Activity = { browserName?: string; deviceType?: string; isMobile?: boolean; city?: string; country?: string }

function deviceName(activity: Activity | undefined): string {
  if (activity?.browserName) return `${activity.browserName} · ${activity.isMobile ? "Mobile" : "Desktop"}`
  if (activity?.isMobile) return "Mobile app"
  return activity?.deviceType || "Unknown device"
}

/** Every phone and browser signed in to this account, and a way to sign the others out. */
export function SignedInDevices() {
  const { user } = useUser()
  const { sessionId } = useAuth()
  const queryClient = useQueryClient()
  const key = ["own-sessions", user?.id]
  const sessions = useQuery({
    queryKey: key,
    queryFn: async () =>
      // Clerk hands back the same list again, with a revoked session marked rather than gone.
      (await user!.getSessions()).filter((s) => s.status === "active").map((s) => ({
        id: s.id,
        device: deviceName(s.latestActivity),
        mobile: Boolean(s.latestActivity?.isMobile),
        place: [s.latestActivity?.city, s.latestActivity?.country].filter(Boolean).join(", "),
        lastActive: s.lastActiveAt.toISOString(),
      })),
    enabled: Boolean(user),
    staleTime: 0,
  })
  const revoke = useMutation({
    mutationFn: async (id: string) => (await user!.getSessions()).find((s) => s.id === id)?.revoke(),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: key }),
    onError: () => Alert.alert("Couldn't sign out that device", "Check your connection and try again."),
  })

  return (
    <Card flush>
      <CardHeader title="Where you're signed in" />
      {sessions.data ? (
        <Divided inset={62}>
          {sessions.data.map((s) => (
            <Row
              key={s.id}
              icon={s.mobile ? "smartphone" : "monitor"}
              title={s.device}
              detail={[s.place, `active ${formatRelativeTime(s.lastActive).toLowerCase()}`].filter(Boolean).join(" · ")}
              trailing={
                s.id === sessionId ? (
                  <Pill label="This phone" />
                ) : (
                  <Button
                    kind="secondary"
                    size="medium"
                    label="Sign out"
                    loading={revoke.isPending && revoke.variables === s.id}
                    disabled={revoke.isPending}
                    onPress={() => revoke.mutate(s.id)}
                  />
                )
              }
            />
          ))}
        </Divided>
      ) : sessions.isError ? (
        <LoadError message="We couldn't check your devices." onRetry={() => void sessions.refetch()} />
      ) : (
        <SkeletonRows count={2} end="button" />
      )}
    </Card>
  )
}
