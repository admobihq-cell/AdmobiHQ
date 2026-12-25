import { useAuth, useUser } from "@clerk/expo"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { Alert } from "react-native"
import { Button, Card, CardHeader, Divided, LoadError, Pill, Row, Screen, SkeletonRows, TourTarget } from "@workspace/mobile-ui"

import { formatRelativeTime } from "@/lib/notifications-data"

type SessionActivity = { browserName?: string; deviceType?: string; isMobile?: boolean; city?: string; country?: string }

function deviceName(activity: SessionActivity | undefined): string {
  if (activity?.browserName) return `${activity.browserName} · ${activity.isMobile ? "Mobile" : "Desktop"}`
  if (activity?.isMobile) return "Mobile app"
  return activity?.deviceType || "Unknown device"
}

export default function SecurityScreen() {
  const queryClient = useQueryClient()
  const { user } = useUser()
  const { sessionId } = useAuth()

  const sessions = useQuery({
    queryKey: ["driver-sessions", user?.id],
    queryFn: async () => {
      // Clerk hands back the same list again, with a revoked session marked rather than gone.
      const list = (await user!.getSessions()).filter((s) => s.status === "active")
      return list.map((s) => ({
        id: s.id,
        device: deviceName(s.latestActivity),
        mobile: Boolean(s.latestActivity?.isMobile),
        place: [s.latestActivity?.city, s.latestActivity?.country].filter(Boolean).join(", "),
        lastActive: s.lastActiveAt.toISOString(),
        revoke: () => s.revoke(),
      }))
    },
    enabled: Boolean(user),
    // Holds functions, so it can't come back from the saved copy.
    gcTime: 0,
    meta: { persist: false },
  })

  const revoke = useMutation({
    mutationFn: (row: { revoke: () => Promise<unknown> }) => row.revoke(),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["driver-sessions", user?.id] }),
    onError: () => Alert.alert("Couldn't sign out that device", "Check your connection and try again."),
  })

  const email = user?.primaryEmailAddress?.emailAddress
  const verified = user?.primaryEmailAddress?.verification?.status === "verified"
  const phone = user?.primaryPhoneNumber?.phoneNumber
  const google = user?.externalAccounts?.find((a) => a.provider === "google")

  return (
    <Screen>
      <TourTarget id="security-methods">
        <Card flush>
          <CardHeader title="How you sign in" />
          <Divided inset={66}>
            <Row
              icon="mail"
              title="Emailed code"
              detail={email}
              trailing={verified ? <Pill tone="good" label="Verified" /> : undefined}
            />
            <Row icon="globe" title="Google" detail={google ? (google.emailAddress ?? "Connected") : "Not connected"} />
            {phone ? <Row icon="phone" title="Phone" detail={phone} /> : null}
          </Divided>
        </Card>
      </TourTarget>

      <Card flush>
        <CardHeader title="Where you're signed in" />
        {sessions.isError ? (
          <LoadError message="We couldn't check your devices." onRetry={() => void sessions.refetch()} />
        ) : !sessions.data ? (
          <SkeletonRows count={2} end="button" />
        ) : (
          <Divided inset={66}>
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
                      loading={revoke.isPending && revoke.variables === s}
                      onPress={() => revoke.mutate(s)}
                    />
                  )
                }
              />
            ))}
          </Divided>
        )}
      </Card>
    </Screen>
  )
}
