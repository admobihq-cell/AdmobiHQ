"use client"

import { useAuth } from "@clerk/nextjs"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { useState } from "react"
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

import { ApiErrorBanner } from "@workspace/ui/components/api-error-banner"
import { Button } from "@workspace/ui/components/button"
import { Checkbox } from "@workspace/ui/components/checkbox"
import { Skeleton } from "@workspace/ui/components/skeleton"

import { getReportSettings, saveReportSettings } from "@/lib/org-client"
import { useOrgPermissions } from "@/lib/use-org"

const KEY = ["customer-report-settings"] as const

/** Who on the team is emailed the monthly and campaign reports. For people who manage the organization. */
export function ReportRecipients() {
  const { can } = useOrgPermissions()
  return can("org:manage") ? <Recipients /> : null
}

function Recipients() {
  const { getToken } = useAuth()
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
    <section className="grid gap-4">
      <div className="space-y-2">
        <h2 className="text-lg font-semibold tracking-tight">Who gets the reports</h2>
        <p className="max-w-2xl text-sm text-muted-foreground">{RECIPIENTS_INTRO}</p>
        {data && !data.configured ? <p className="max-w-2xl text-sm text-muted-foreground">{RECIPIENTS_DEFAULT}</p> : null}
      </div>
      {!data || !choices ? (
        isError ? (
          <ApiErrorBanner message="We couldn't load who gets the reports." onRetry={() => void refetch()} />
        ) : (
          <div className="grid gap-3 rounded-lg border p-4" role="status" aria-label="Loading your team">
            <Skeleton className="h-10 w-full" />
            <Skeleton className="h-10 w-full" />
          </div>
        )
      ) : (
        <>
          <div className="overflow-hidden rounded-lg border bg-card">
            <div className="flex items-center border-b bg-muted/40 py-2 pr-2 pl-4 text-xs font-medium text-muted-foreground">
              <span className="flex-1">Team member</span>
              <span className="w-17 text-center">Monthly</span>
              <span className="w-17 text-center">Campaign</span>
            </div>
            <ul className="divide-y">
              {data.members.map((member) => {
                const name = memberName(member)
                return (
                  <li key={member.clerkUserId} className="flex items-center py-1.5 pr-2 pl-4">
                    <div className="min-w-0 flex-1 py-1.5 pr-3">
                      <p className="text-sm font-medium wrap-anywhere">{name}</p>
                      {member.email && member.email !== name ? <p className="text-xs wrap-anywhere text-muted-foreground">{member.email}</p> : null}
                      {member.canSeeMoney ? null : <p className="text-xs text-muted-foreground">{NO_MONEY_COPY}</p>}
                    </div>
                    {REPORT_KINDS.map((kind) => (
                      <label key={kind} className="flex h-11 w-17 cursor-pointer items-center justify-center rounded-md hover:bg-muted/50">
                        <Checkbox
                          aria-label={`${REPORT_KIND_LABELS[kind].label} to ${name}`}
                          checked={choices[kind].includes(member.clerkUserId)}
                          disabled={save.isPending}
                          onCheckedChange={() => {
                            save.reset()
                            setDraft(toggleRecipient(choices, kind, member.clerkUserId))
                          }}
                        />
                      </label>
                    ))}
                  </li>
                )
              })}
            </ul>
          </div>
          <div className="grid gap-1 text-sm text-muted-foreground">
            {REPORT_KINDS.map((kind) => (
              <p key={kind}>
                <span className="font-medium text-foreground">{REPORT_KIND_LABELS[kind].label}:</span> {REPORT_KIND_LABELS[kind].about}
                {choices[kind].length === 0 ? <span className="font-medium text-foreground"> {nobodyGets(kind)}</span> : null}
              </p>
            ))}
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <Button type="button" disabled={!draft} loading={save.isPending} loadingText={save.variables?.onlyCheck ? "Checking…" : "Saving…"} onClick={() => save.mutate({ choices })}>
              Save
            </Button>
            <p role="status" className="text-sm text-muted-foreground empty:hidden">
              {result?.outcome === "saved" ? "Saved." : draft && save.isIdle ? "Not saved yet." : null}
            </p>
          </div>
          <div role="alert" className="flex flex-wrap items-center gap-3 text-sm empty:hidden">
            {result?.outcome === "not_saved" ? <p className="text-destructive">{result.message}</p> : null}
            {result?.outcome === "unknown" ? (
              <>
                <p>{result.message}</p>
                <Button type="button" size="sm" variant="outline" onClick={() => save.mutate({ choices, onlyCheck: true })}>
                  Check again
                </Button>
              </>
            ) : null}
          </div>
        </>
      )}
    </section>
  )
}
