import { useMutation, useQueryClient } from "@tanstack/react-query"
import { Button, Card, Divided, InfoRow, Notice, Sheet, Text, type as typeScale, useUi } from "@workspace/mobile-ui"
import { OpsApiError } from "@workspace/ops-api-client"
import {
  announcementDelivery,
  createInFlightGuard,
  describeAnnouncementTargets,
  describeAudience,
  describeChannels,
  formatDateTime,
  moneyOutcomeUnknown,
  type AnnouncementDto,
  type AnnouncementTargetApp,
} from "@workspace/ops-contracts"
import { useMemo, useState } from "react"
import { View } from "react-native"

import { AnnouncementPreview } from "@/components/announcements/announcement-preview"
import { formatOpsError } from "@/lib/format-error"
import { API_URL, useOpsClient } from "@/lib/ops-client"
import { sentence } from "@/lib/sentence"

const plural = (n: number, word: string) => `${n.toLocaleString()} ${word}${n === 1 ? "" : "s"}`

/** One past announcement: what was sent (with sample names filled in), how it went, and sending it again or deleting it. */
export function AnnouncementDetailSheet({ announcement: a, onClose }: { announcement: AnnouncementDto | null; onClose: () => void }) {
  const ui = useUi()
  const client = useOpsClient()
  const queryClient = useQueryClient()
  // Asked in this sheet, not a second one on top of it.
  const guard = useMemo(() => createInFlightGuard(), [])
  const [asking, setAsking] = useState<"resend" | "delete" | null>(null)
  const act = useMutation({
    mutationFn: async ({ kind, target }: { kind: "resend" | "delete"; target: AnnouncementDto }) => {
      if (kind === "delete") return client.notifications.delete(target.id)
      return client.notifications.broadcast({
        title: target.title,
        body: target.body,
        category: (target.category ?? "announcement") as "announcement" | "campaign" | "billing" | "promo" | "system",
        target_apps: target.target_apps as AnnouncementTargetApp[],
        image_url: target.image_url,
      })
    },
    onSuccess: onClose,
    onSettled: () => void queryClient.invalidateQueries({ queryKey: ["announcements", "list"] }),
  })
  // A send that got no answer may still have gone out, so it isn't offered again here.
  const unsure = asking === "resend" && act.error !== null && moneyOutcomeUnknown(act.error instanceof OpsApiError ? act.error.status : null)
  const close = () => {
    if (!act.isPending) onClose()
  }
  const d = a ? announcementDelivery(a) : null
  const wholeApp = (a?.audience ?? "apps") === "apps"
  // A greeting counts people, not phones: nobody is waited for.
  const greeting = a?.audience === "holiday"
  const targets = a ? describeAnnouncementTargets(a.target_apps) : ""

  return (
    <Sheet
      visible={a !== null}
      onClose={close}
      title={asking === "resend" ? "Send it again?" : asking === "delete" ? "Delete this?" : "Announcement"}
      footer={
        !a ? undefined : asking ? (
          <>
            {unsure ? null : (
              <Button
                sends
                kind={asking === "delete" ? "danger" : "primary"}
                label={asking === "delete" ? "Delete" : "Send again"}
                loading={act.isPending}
                onPress={() => {
                  if (guard.tryStart()) act.mutate({ kind: asking, target: a }, { onSettled: () => guard.finish() })
                }}
              />
            )}
            <Button kind="text" label={unsure ? "Close" : "Back"} disabled={act.isPending} onPress={unsure ? onClose : () => setAsking(null)} />
          </>
        ) : (
          <>
            {/* Chosen advertisers aren't kept, so that can't be repeated. A greeting goes to each person once. */}
            {!wholeApp ? null : <Button kind="secondary" icon="refresh-cw" label="Send again" onPress={() => setAsking("resend")} />}
            {a.deleted_at || greeting ? null : <Button kind="text" label="Delete" onPress={() => setAsking("delete")} />}
          </>
        )
      }
    >
      {!a || !d ? null : asking ? (
        <>
          <Text style={{ ...typeScale.body, color: ui.muted }}>
            {asking === "resend"
              ? `“${a.title}” goes out as a new push to everyone with the ${targets} app. It can't be called back.`
              : `“${a.title}” disappears from people's apps. It stays in this list, marked as deleted.`}
          </Text>
          {unsure ? (
            <Notice title="We didn't get an answer" detail="It may already have gone out. Check the list before you send it again." />
          ) : act.error ? (
            <Notice title={formatOpsError(act.error, API_URL)} />
          ) : null}
        </>
      ) : (
        <>
          <AnnouncementPreview title={a.title} body={a.body} imageUri={a.image_url} imageAlt={a.image_alt} targetApps={a.target_apps} timestamp={formatDateTime(a.created_at)} />
          <Card>
            <View style={{ flexDirection: "row", alignItems: "baseline", justifyContent: "space-between", gap: 12 }}>
              <Text style={typeScale.card}>Delivery</Text>
              {d.target > 0 ? (
                <Text style={{ ...typeScale.meta, color: ui.muted }}>
                  {d.delivered.toLocaleString()} of {d.target.toLocaleString()}
                </Text>
              ) : null}
            </View>
            {d.target === 0 ? (
              <Text style={{ ...typeScale.meta, color: ui.muted }}>{greeting ? "Nobody has been greeted yet." : "No one had the chosen apps installed."}</Text>
            ) : (
              <>
                <View
                  style={{ height: 8, borderRadius: 4, overflow: "hidden", flexDirection: "row", backgroundColor: ui.track }}
                  accessible
                  accessibilityRole="image"
                  accessibilityLabel={`${d.delivered} of ${d.target} delivered, ${d.invalid} unreachable, ${d.unconfirmed} unconfirmed`}
                >
                  <View style={{ width: `${d.deliveredPct}%`, backgroundColor: ui.good }} />
                  <View style={{ width: `${d.invalidPct}%`, backgroundColor: ui.bad }} />
                </View>
                <Legend color={ui.good} text={`${plural(d.delivered, "person").replace("persons", "people")} reached`} />
                {d.invalid > 0 ? <Legend color={ui.bad} text={`${plural(d.invalid, "phone")} no longer registered`} /> : null}
                {d.unconfirmed > 0 ? (
                  <Legend
                    color={ui.faint}
                    text={greeting ? `${plural(d.unconfirmed, "person").replace("persons", "people")} not reached` : `${plural(d.unconfirmed, "push").replace("pushs", "pushes")} not confirmed yet`}
                  />
                ) : null}
                {greeting || (d.unconfirmed > 0 && (!a.channels?.length || a.channels.includes("push"))) ? (
                  <Text style={{ ...typeScale.meta, color: ui.muted }}>
                    {greeting
                      ? "People who turned greetings off only get the inbox note."
                      : "People who turned these off only get the inbox note, so some may never be confirmed."}
                  </Text>
                ) : null}
              </>
            )}
          </Card>
          <Card flush>
            <Divided>
              <InfoRow label="Sent to" value={describeAudience(a)} />
              {wholeApp ? null : <InfoRow label="Channels" value={describeChannels(a.channels ?? [])} />}
              {a.channels?.includes("email") ? (
                <InfoRow label="Emails" value={`${a.email_sent_count ?? 0} sent${(a.email_failed_count ?? 0) > 0 ? `, ${a.email_failed_count} failed` : ""}`} />
              ) : null}
              <InfoRow label="Category" value={sentence(a.category ?? "announcement")} />
              <InfoRow label="Sent by" value={a.sent_by_email ?? "Unknown"} />
              <InfoRow label="Status" value={a.deleted_at ? `Deleted ${formatDateTime(a.deleted_at)}` : sentence(a.status)} />
            </Divided>
          </Card>
        </>
      )}
    </Sheet>
  )
}

function Legend({ color, text }: { color: string; text: string }) {
  const ui = useUi()
  return (
    <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
      <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: color }} />
      <Text style={{ ...typeScale.meta, color: ui.muted }}>{text}</Text>
    </View>
  )
}
