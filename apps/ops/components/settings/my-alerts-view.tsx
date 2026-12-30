"use client"

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { toast } from "sonner"
import { isAlwaysOn, OPS_ALERTS, type AlertChannel, type AlertPreferenceInput, type MyAlertDto, type MyAlertsDto } from "@workspace/ops-contracts"

import { Button } from "@workspace/ui/components/button"
import { Card } from "@workspace/ui/components/card"
import { Skeleton } from "@workspace/ui/components/skeleton"

import { FlagSwitch } from "@/components/settings/platform-flags-view"
import { useOpsClient } from "@/lib/ops-client"

const ALERTS_KEY = ["ops-my-alerts"]
const messageOf = (error: unknown) => (error instanceof Error ? error.message : "Something went wrong. Try again.")

export function MyAlertsView() {
  const client = useOpsClient()
  const queryClient = useQueryClient()
  const mine = useQuery({ queryKey: ALERTS_KEY, queryFn: () => client.alerts.mine() })

  const set = ({ type, channel, enabled }: AlertPreferenceInput) =>
    queryClient.setQueryData<MyAlertsDto>(ALERTS_KEY, (old) =>
      old && { ...old, alerts: old.alerts.map((alert) => (alert.type === type ? { ...alert, [channel]: enabled } : alert)) },
    )

  const save = useMutation({
    mutationFn: (choice: AlertPreferenceInput) => client.alerts.update(choice),
    onMutate: set,
    onError: (error, choice) => {
      // Only this switch goes back: another may have been flipped meanwhile.
      set({ ...choice, enabled: !choice.enabled })
      toast.error(`That didn't save. ${messageOf(error)}`)
    },
  })

  const test = useMutation({
    mutationFn: (channel: AlertChannel) => client.alerts.sendTest(channel),
    onSuccess: ({ sentTo }) => toast.success(`Test sent to ${sentTo}`),
    onError: (error) => toast.error(messageOf(error)),
  })

  return (
    <div className="space-y-6">
      <div className="space-y-1">
        <h2 className="text-xl font-semibold tracking-tight">My alerts</h2>
        <p className="max-w-2xl text-sm text-muted-foreground">
          What reaches you, and how. This changes your alerts only. You see the ones your role covers.
        </p>
      </div>

      {mine.data ? (
        <>
          <Card className="gap-0 py-0">
            <table className="w-full text-sm">
              <caption className="sr-only">Your alerts by phone and email. A dash means that alert isn&apos;t sent that way.</caption>
              <thead>
                <tr className="border-b text-xs text-muted-foreground">
                  <th scope="col" className="p-4 text-left font-medium">
                    Alert
                  </th>
                  <th scope="col" className="w-20 px-2 py-4 text-center font-medium sm:w-28">
                    Phone
                  </th>
                  <th scope="col" className="w-20 px-2 py-4 text-center font-medium sm:w-28">
                    Email
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y">
                {mine.data.alerts.map((alert) => (
                  <tr key={alert.type}>
                    <th scope="row" className="p-4 text-left font-normal">
                      <span className="block font-medium">{OPS_ALERTS[alert.type].label}</span>
                      <span className="block text-xs text-muted-foreground">{OPS_ALERTS[alert.type].about}</span>
                    </th>
                    <ChannelCell alert={alert} channel="push" onChange={save.mutate} />
                    <ChannelCell alert={alert} channel="email" onChange={save.mutate} />
                  </tr>
                ))}
              </tbody>
            </table>
          </Card>

          <section aria-labelledby="where-title" className="space-y-3">
            <h3 id="where-title" className="text-sm font-semibold">
              Where they go
            </h3>
            <Card className="gap-0 divide-y py-0">
              <Destination
                name="Phone"
                detail={
                  mine.data.phones === 0
                    ? "Sign in to the ops app to get phone alerts."
                    : `${mine.data.phones} ${mine.data.phones === 1 ? "phone" : "phones"} signed in to the ops app`
                }
                disabled={mine.data.phones === 0 || test.isPending}
                onTest={() => test.mutate("push")}
              />
              <Destination name="Email" detail={mine.data.email} disabled={test.isPending} onTest={() => test.mutate("email")} />
            </Card>
          </section>
        </>
      ) : mine.isError ? (
        <Card className="items-start gap-3 p-5">
          <p role="alert" className="text-sm">
            Couldn&apos;t load your alerts. {messageOf(mine.error)}
          </p>
          <Button variant="outline" onClick={() => void mine.refetch()}>
            Try again
          </Button>
        </Card>
      ) : (
        <Skeleton aria-label="Loading" className="h-96 w-full" />
      )}
    </div>
  )
}

function ChannelCell({ alert, channel, onChange }: { alert: MyAlertDto; channel: AlertChannel; onChange: (choice: AlertPreferenceInput) => void }) {
  const enabled = alert[channel]
  const way = channel === "push" ? "phone" : "email"
  return (
    <td className="px-2 py-4 text-center align-middle">
      {enabled === null ? (
        <span className="text-muted-foreground">
          <span aria-hidden>–</span>
          <span className="sr-only">Not sent by {way}</span>
        </span>
      ) : isAlwaysOn(alert.type, channel) ? (
        <span className="text-xs text-muted-foreground">Always on</span>
      ) : (
        <FlagSwitch
          checked={enabled}
          disabled={false}
          label={`${OPS_ALERTS[alert.type].label} by ${way}`}
          onChange={() => onChange({ type: alert.type, channel, enabled: !enabled })}
        />
      )}
    </td>
  )
}

function Destination({ name, detail, disabled, onTest }: { name: string; detail: string; disabled: boolean; onTest: () => void }) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 p-4">
      <div className="min-w-0">
        <p className="text-sm font-medium">{name}</p>
        <p className="text-xs break-words text-muted-foreground">{detail}</p>
      </div>
      <Button variant="outline" size="sm" disabled={disabled} aria-label={`Send me a test by ${name.toLowerCase()}`} onClick={onTest}>
        Send me a test
      </Button>
    </div>
  )
}
