import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { useState } from "react"
import { Switch, View } from "react-native"
import { Button, Card, CardHeader, Divided, LoadError, Notice, Row, SkeletonRows, Text, type, useUi } from "@workspace/mobile-ui"
import { REPORT_KINDS, type ReportSettingsInput } from "@workspace/ops-contracts"
import {
  NO_MONEY_COPY,
  RECIPIENTS_DEFAULT,
  RECIPIENTS_INTRO,
  REPORT_KIND_LABELS,
  memberName,
  nobodyGets,
  recipientChoices,
  saveRecipients,
  toggleRecipient,
} from "@workspace/ops-contracts/report-sharing-ui"

import { useTokenGetter } from "@/lib/auth/use-token-getter"
import { usePlatformFlag } from "@/lib/flags"
import { getReportSettings, saveReportSettings } from "@/lib/org-client"
import { useOrgPermissions } from "@/lib/use-org"

const KEY = ["customer-report-settings"] as const

/** Who on the team is emailed the monthly and campaign reports. For people who manage the organization. */
export function ReportRecipients() {
  const { can } = useOrgPermissions()
  const on = usePlatformFlag("campaign_reports")
  return on && can("org:manage") ? <Recipients /> : null
}

function Recipients() {
  const ui = useUi()
  const getToken = useTokenGetter()
  const queryClient = useQueryClient()
  const { data, isError, refetch } = useQuery({ queryKey: KEY, queryFn: () => getReportSettings(getToken), retry: false })
  const [draft, setDraft] = useState<ReportSettingsInput | null>(null)
  const save = useMutation({
    mutationFn: ({ choices, onlyCheck }: { choices: ReportSettingsInput; onlyCheck?: boolean }) =>
      saveRecipients({ save: (c) => saveReportSettings(getToken, c), read: () => getReportSettings(getToken) }, choices, { onlyCheck }),
    onSuccess: (result) => {
      // Also after a refusal: someone on the list may have left the team meanwhile.
      if (result.outcome !== "unknown" && result.settings) queryClient.setQueryData(KEY, result.settings)
      if (result.outcome === "saved" || (result.outcome === "not_saved" && result.changed)) setDraft(null)
    },
  })
  const result = save.data
  // Filtered again, because the team can change while this is open.
  const choices = data && recipientChoices({ ...data, ...draft })

  return (
    <View style={{ gap: 12 }}>
      <View style={{ gap: 4 }}>
        <Text style={type.card} accessibilityRole="header">
          Who gets the reports
        </Text>
        <Text style={{ ...type.meta, color: ui.muted }}>{RECIPIENTS_INTRO}</Text>
        {data && !data.configured ? <Text style={{ ...type.meta, color: ui.muted }}>{RECIPIENTS_DEFAULT}</Text> : null}
      </View>
      {!data || !choices ? (
        isError ? (
          <LoadError message="We couldn't load who gets the reports." onRetry={() => void refetch()} />
        ) : (
          <Card flush>
            <SkeletonRows count={2} lead="none" />
          </Card>
        )
      ) : (
        <>
          {REPORT_KINDS.map((kind) => (
            <Card key={kind} flush>
              <CardHeader title={REPORT_KIND_LABELS[kind].label} />
              <Text style={{ ...type.meta, color: ui.muted, paddingHorizontal: 14, paddingBottom: 4 }}>{REPORT_KIND_LABELS[kind].about}</Text>
              <Divided>
                {data.members.map((member) => {
                  const name = memberName(member)
                  const on = choices[kind].includes(member.clerkUserId)
                  return (
                    <Row
                      key={member.clerkUserId}
                      title={name}
                      detail={on && !member.canSeeMoney ? NO_MONEY_COPY : member.email !== name ? (member.email ?? undefined) : undefined}
                      trailing={
                        <Switch
                          accessibilityLabel={`${REPORT_KIND_LABELS[kind].label} to ${name}`}
                          value={on}
                          disabled={save.isPending}
                          onValueChange={() => {
                            save.reset()
                            setDraft(toggleRecipient(choices, kind, member.clerkUserId))
                          }}
                          trackColor={{ true: ui.good, false: ui.border }}
                          thumbColor={ui.card}
                          ios_backgroundColor={ui.border}
                        />
                      }
                    />
                  )
                })}
                {choices[kind].length === 0 ? (
                  <Text style={{ ...type.meta, color: ui.muted, paddingHorizontal: 14, paddingVertical: 12 }}>{nobodyGets(kind)}</Text>
                ) : null}
              </Divided>
            </Card>
          ))}
          <View accessibilityLiveRegion="assertive" style={{ gap: 8 }}>
            {result?.outcome === "not_saved" ? <Notice tone="bad" title={result.message} /> : null}
            {result?.outcome === "unknown" ? (
              <>
                <Notice tone="review" title={result.message} />
                <Button sends kind="secondary" size="medium" label="Check again" onPress={() => save.mutate({ choices, onlyCheck: true })} />
              </>
            ) : null}
            {result?.outcome === "saved" ? <Notice tone="good" icon="check" title="Saved" /> : null}
          </View>
          {draft ? <Button sends label="Save who gets them" loading={save.isPending} onPress={() => save.mutate({ choices })} /> : null}
        </>
      )}
    </View>
  )
}
