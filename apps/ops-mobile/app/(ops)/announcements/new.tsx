import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { Button, Card, Divided, Notice, Screen, Segmented, Sheet, Text, TourTarget, type as typeScale, useUi } from "@workspace/mobile-ui"
import { OpsApiError } from "@workspace/ops-api-client"
import {
  ANNOUNCEMENT_FORM_FIELDS,
  ANNOUNCEMENT_TARGET_APP_OPTIONS,
  CATEGORY_FOR_INTENT,
  OUTREACH_CHANNELS,
  createInFlightGuard,
  describeAnnouncementTargets,
  describeChannels,
  moneyOutcomeUnknown,
  parseOutreachParams,
  templateForIntent,
  type AnnouncementTargetApp,
  type AnnouncementTemplateDto,
  type BroadcastCreateInput,
  type OutreachChannel,
  type OutreachMemberScope,
} from "@workspace/ops-contracts"
import { useLocalSearchParams, useRouter } from "expo-router"
import { useEffect, useMemo, useRef, useState } from "react"
import { View } from "react-native"

import { AnnouncementPreview } from "@/components/announcements/announcement-preview"
import { CheckRow } from "@/components/announcements/check-row"
import { ImageField } from "@/components/announcements/image-field"
import { ChannelRows, EMPTY_MESSAGE, MessageFields, messageProblem, type Message } from "@/components/announcements/message-fields"
import { OrgAudience, plural, type PickedOrg } from "@/components/announcements/org-audience"
import { PickerField } from "@/components/finances/picker-field"
import { Label } from "@/components/ui"
import type { AnnouncementImage } from "@/lib/announcement-image"
import { formatOpsError } from "@/lib/format-error"
import { API_URL, useOpsClient } from "@/lib/ops-client"
import { usePageHeader } from "@/lib/page-header"
import { useAnnouncementTemplates } from "@/lib/use-announcement-templates"
import { useLeaveGuard } from "@/lib/use-leave-guard"

const CATEGORIES = (ANNOUNCEMENT_FORM_FIELDS.find((field) => field.name === "category")?.options ?? []).map((o) => ({ value: o.value, label: o.label }))
const OWN_WORDS = "custom"

/**
 * Writes an announcement to everyone with an app, or to chosen advertisers by in-app notice, push and
 * email. Opened with `?orgs=1,2&intent=dormant` it starts on those advertisers with the matching template.
 */
export default function NewAnnouncementScreen() {
  usePageHeader("New announcement")
  const ui = useUi()
  const router = useRouter()
  const client = useOpsClient()
  const queryClient = useQueryClient()
  const prefill = parseOutreachParams(useLocalSearchParams<{ orgs?: string; intent?: string }>())
  const prefillKey = prefill.orgIds.join(",")
  // A second press before the screen updates would message everyone twice.
  const guard = useMemo(() => createInFlightGuard(), [])

  const [audience, setAudience] = useState<"apps" | "orgs">(prefillKey ? "orgs" : "apps")
  const [apps, setApps] = useState<string[]>(["customer-mobile"])
  const [orgs, setOrgs] = useState<PickedOrg[]>([])
  const [scope, setScope] = useState<OutreachMemberScope>("owners_admins")
  const [channels, setChannels] = useState<OutreachChannel[]>([...OUTREACH_CHANNELS])
  const [templateId, setTemplateId] = useState<number | null>(null)
  const [category, setCategory] = useState("announcement")
  const [message, setMessage] = useState<Message>(EMPTY_MESSAGE)
  const [image, setImage] = useState<AnnouncementImage | null>(null)
  const [imageBusy, setImageBusy] = useState(false)
  const [touched, setTouched] = useState(false)
  const [problem, setProblem] = useState<string | null>(null)
  const [asking, setAsking] = useState(false)
  const allowLeaving = useLeaveGuard(touched, "This announcement hasn't been sent.")

  const toOrgs = audience === "orgs"
  const email = toOrgs && channels.includes("email")

  /** Any edit: remembers there's something to lose, and drops a complaint about what was there before. */
  const edit =
    <A,>(apply: (next: A) => void) =>
    (next: A) => {
      setTouched(true)
      setProblem(null)
      apply(next)
    }

  const templates = useAnnouncementTemplates()
  const applyTemplate = (t: AnnouncementTemplateDto) => {
    setTemplateId(t.id)
    setMessage({ title: t.title, body: t.body, email_subject: t.email_subject, email_body: t.email_body })
    setChannels(t.default_channels.length ? t.default_channels : [...OUTREACH_CHANNELS])
    setCategory(CATEGORY_FOR_INTENT[t.intent] ?? "announcement")
  }
  // Once, when the templates arrive, and never over words already typed.
  const templateApplied = useRef(false)
  useEffect(() => {
    if (templateApplied.current || !prefill.intent || !templates.data) return
    templateApplied.current = true
    const match = templateForIntent(templates.data, prefill.intent)
    if (match && !touched) applyTemplate(match)
  }, [prefill.intent, templates.data, touched])

  // Names for the advertisers in the link.
  const named = useQuery({
    queryKey: ["outreach-orgs", "ids", prefillKey],
    queryFn: () => client.notifications.searchOrgs({ ids: prefill.orgIds }),
    enabled: prefillKey !== "",
  })
  const orgsNamed = useRef(false)
  useEffect(() => {
    if (orgsNamed.current || !named.data) return
    orgsNamed.current = true
    const found = named.data.items
    setOrgs((now) => [...found, ...now.filter((org) => !found.some((f) => f.id === org.id))])
  }, [named.data])

  const orgIds = orgs.map((org) => org.id)
  const reach = useQuery({
    queryKey: ["outreach-reach", orgIds, scope, channels],
    queryFn: () => client.notifications.previewOrgBroadcast({ org_ids: orgIds, member_scope: scope, ...(channels.length > 0 ? { channels } : {}) }),
    enabled: toOrgs && orgIds.length > 0,
    staleTime: 0,
  })

  const send = useMutation({
    mutationFn: async () => {
      const shared = { title: message.title.trim(), body: message.body.trim(), category: category as BroadcastCreateInput["category"] }
      if (toOrgs) {
        return client.notifications.broadcastOrgs({
          ...shared,
          org_ids: orgIds,
          member_scope: scope,
          channels,
          template_id: templateId,
          ...(email ? { email_subject: message.email_subject.trim(), email_body: message.email_body.trim() } : {}),
        })
      }
      const uploaded = image ? await client.notifications.uploadImage({ uri: image.uri, name: "announcement.jpg", type: "image/jpeg" }).catch((cause) => {
            // Nothing has been sent yet, so this must not read as "it may already have gone out".
            const failed = new Error(`The image didn't upload, so nothing was sent. ${formatOpsError(cause, API_URL)}`)
            failed.name = "ImageUploadError"
            throw failed
          }) : null
      return client.notifications.broadcast({ ...shared, target_apps: apps as AnnouncementTargetApp[], image_url: uploaded?.url ?? null })
    },
    onSuccess: () => {
      allowLeaving()
      router.dismissTo("/(ops)/announcements")
    },
    onSettled: () => {
      guard.finish()
      void queryClient.invalidateQueries({ queryKey: ["announcements", "list"] })
    },
  })
  const unsure = send.error !== null && send.error.name !== "ImageUploadError" && moneyOutcomeUnknown(send.error instanceof OpsApiError ? send.error.status : null)

  const review = () => {
    const found =
      !toOrgs && apps.length === 0
        ? "Choose at least one app."
        : toOrgs && orgs.length === 0
          ? "Choose at least one advertiser."
          : toOrgs && channels.length === 0
            ? "Choose at least one way to send it."
            : (messageProblem(message, email) ??
              (!toOrgs || reach.data?.people
                ? null
                : reach.data
                  ? "There's nobody to message in the advertisers you chose."
                  : reach.isError
                    ? "We couldn't count who this reaches. Try again."
                    : "Still counting who this reaches. Try again in a moment."))
    setProblem(found)
    if (found) return
    send.reset()
    setAsking(true)
  }

  const targets = describeAnnouncementTargets(apps)
  const names = orgs.length <= 3 ? orgs.map((o) => o.name).join(", ") : `${orgs.slice(0, 3).map((o) => o.name).join(", ")} and ${orgs.length - 3} more`

  return (
    <>
      <Screen
        footer={
          <View style={{ flex: 1, gap: 10 }}>
            {problem ? <Notice title={problem} /> : null}
            <Button label={toOrgs && reach.data?.people ? `Review and send to ${plural(reach.data.people, "person", "people")}` : "Review and send"} disabled={imageBusy} onPress={review} />
          </View>
        }
      >
        <TourTarget id="announcement-audience">
          <Segmented
            fill
            options={[
              { value: "apps", label: "Everyone" },
              { value: "orgs", label: "Chosen advertisers" },
            ]}
            value={audience}
            onChange={(next) => {
              setAudience(next)
              setProblem(null)
            }}
          />
        </TourTarget>
        {toOrgs ? (
          <>
            {templates.data?.length ? (
              <PickerField
                label="Start from"
                placeholder="My own words"
                options={[{ value: OWN_WORDS, label: "My own words" }, ...templates.data.map((t) => ({ value: String(t.id), label: t.name }))]}
                value={templateId === null ? OWN_WORDS : String(templateId)}
                onSelect={edit((value: string) => {
                  const template = templates.data.find((t) => String(t.id) === value)
                  if (template) applyTemplate(template)
                  else setTemplateId(null)
                })}
              />
            ) : null}
            {named.isError && !orgs.length ? <Notice title="We couldn't load the advertisers you picked. Choose them again." /> : null}
            <OrgAudience orgs={orgs} onOrgsChange={edit(setOrgs)} scope={scope} onScopeChange={edit(setScope)} reach={{ data: reach.data, isError: reach.isError, refetch: () => void reach.refetch() }} />
            <View>
              <Label>Send by</Label>
              <Card flush>
                <Divided>{ChannelRows({ value: channels, onChange: edit(setChannels) })}</Divided>
              </Card>
            </View>
          </>
        ) : (
          <View>
            <Label>Send to</Label>
            <Card flush>
              <Divided>
                {ANNOUNCEMENT_TARGET_APP_OPTIONS.map((option) => (
                  <CheckRow
                    key={option.value}
                    label={option.label}
                    detail={option.value.endsWith("mobile") ? "Push notification" : "In the notification list"}
                    checked={apps.includes(option.value)}
                    onPress={() => edit(setApps)(apps.includes(option.value) ? apps.filter((app) => app !== option.value) : [...apps, option.value])}
                  />
                ))}
              </Divided>
            </Card>
          </View>
        )}

        <PickerField label="Category" placeholder="Choose one" options={CATEGORIES} value={category} onSelect={edit(setCategory)} />
        <MessageFields value={message} onChange={edit(setMessage)} email={email} />
        {toOrgs ? null : <ImageField value={image} onChange={edit(setImage)} onBusyChange={setImageBusy} />}
        <AnnouncementPreview title={message.title} body={message.body} imageUri={toOrgs ? null : image?.uri} targetApps={toOrgs ? ["customer-mobile"] : apps} />
      </Screen>

      <Sheet
        visible={asking}
        onClose={() => {
          if (!send.isPending) setAsking(false)
        }}
        title={toOrgs ? `Send to ${plural(reach.data?.people ?? 0, "person", "people")}?` : `Send to ${targets}?`}
        footer={
          <>
            {send.error && !unsure ? <Notice title={formatOpsError(send.error, API_URL)} /> : null}
            {unsure ? (
              <>
                <Notice title="We didn't get an answer" detail="It may already have gone out. Check the list before you send it again." />
                <Button
                  label="Check the list"
                  onPress={() => {
                    allowLeaving()
                    router.dismissTo("/(ops)/announcements")
                  }}
                />
              </>
            ) : (
              <Button
                icon="send"
                label="Send now"
                loading={send.isPending}
                onPress={() => {
                  if (guard.tryStart()) send.mutate()
                }}
              />
            )}
            <Button kind="text" label="Back" disabled={send.isPending} onPress={() => setAsking(false)} />
          </>
        }
      >
        <Text style={{ ...typeScale.body, color: ui.muted }}>
          {toOrgs
            ? `“${message.title.trim()}” goes to ${scope === "owners_admins" ? "the owners and admins" : "everyone"} at ${names}. It can't be called back.`
            : `“${message.title.trim()}” goes to everyone with the ${targets} app${image ? ", with your image" : ""}. It can't be called back.`}
        </Text>
        {toOrgs ? <Text style={{ ...typeScale.body, color: ui.muted }}>Sent by: {describeChannels(channels)}</Text> : null}
      </Sheet>
    </>
  )
}
