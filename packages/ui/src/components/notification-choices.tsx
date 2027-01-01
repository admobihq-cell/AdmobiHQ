"use client"

import { useEffect, useState, useSyncExternalStore } from "react"
import type {
  NotificationAudience,
  NotificationPreferenceInput,
  NotificationPreferencesDto,
  PlatformFlagKey,
} from "@workspace/ops-contracts"
import { ALWAYS_ON_NOTE, choiceRows, createNotificationChoices, type ChoiceRow } from "@workspace/ops-contracts/notification-choices"

import { ApiErrorBanner } from "@workspace/ui/components/api-error-banner"
import { Button } from "@workspace/ui/components/button"
import { Checkbox } from "@workspace/ui/components/checkbox"
import { Skeleton } from "@workspace/ui/components/skeleton"

const COLUMNS = [
  { channel: "push", label: "Phone", name: "phone alert" },
  { channel: "email", label: "Email", name: "email" },
] as const

/**
 * A person's own choices: each optional message, by phone and by email. A switch moves at once, and goes back with a
 * message when it couldn't be saved. `request` reads the choices, or saves one change and answers with all of them.
 */
export function NotificationChoices({
  audience,
  flags,
  request,
}: {
  audience: NotificationAudience
  /** Platform flags that are on. What isn't sent yet has no switch. */
  flags: readonly string[]
  request: (change?: NotificationPreferenceInput) => Promise<NotificationPreferencesDto>
}) {
  const [store] = useState(() => createNotificationChoices(request))
  const { status, preferences, problem, unsure, checking } = useSyncExternalStore(store.subscribe, store.get, store.get)
  useEffect(() => void store.load(), [store])

  if (status === "error") return <ApiErrorBanner message="We couldn't load your choices." onRetry={() => void store.load()} />
  if (status === "loading") {
    return (
      <div className="grid gap-3 rounded-lg border p-4" role="status" aria-label="Loading your choices">
        <Skeleton className="h-10 w-full" />
        <Skeleton className="h-10 w-full" />
        <Skeleton className="h-10 w-full" />
      </div>
    )
  }

  const rows = choiceRows(preferences, (flag: PlatformFlagKey) => flags.includes(flag))
  const change = (row: ChoiceRow, channel: "push" | "email", enabled: boolean) => store.set({ type: row.type, channel, enabled })
  return (
    <div className="grid gap-3">
      <div className="overflow-hidden rounded-lg border bg-card">
        <div className="flex items-center border-b bg-muted/40 py-2 pr-2 pl-4 text-xs font-medium text-muted-foreground">
          <span className="flex-1">Message</span>
          {COLUMNS.map((c) => (
            <span key={c.channel} className="w-14 text-center">
              {c.label}
            </span>
          ))}
        </div>
        <ul className="divide-y">
          {rows.map((row) => (
            <li key={row.type} className="flex items-center py-1.5 pr-2 pl-4">
              <div className="min-w-0 flex-1 py-1.5 pr-3">
                <p className="text-sm font-medium">{row.label}</p>
                <p className="text-xs text-muted-foreground">{row.about}</p>
              </div>
              {COLUMNS.map(({ channel, name }) => {
                const value = row[channel]
                return value === null ? (
                  <span key={channel} className="w-14 text-center text-xs text-muted-foreground">
                    <span aria-hidden>–</span>
                    <span className="sr-only">Never sent by {name}</span>
                  </span>
                ) : (
                  // The whole cell takes the press, so it's big enough for a finger.
                  <label key={channel} className="flex h-11 w-14 cursor-pointer items-center justify-center rounded-md hover:bg-muted/50">
                    <Checkbox aria-label={`${row.label} by ${name}`} checked={value} onCheckedChange={(on) => change(row, channel, on === true)} />
                  </label>
                )
              })}
            </li>
          ))}
        </ul>
      </div>
      <p role="alert" className="text-sm text-destructive empty:hidden">
        {problem}
      </p>
      <div role="alert" className="flex flex-wrap items-center gap-3 text-sm empty:hidden">
        {unsure ? (
          <>
            <p>{unsure}</p>
            <Button type="button" size="sm" variant="outline" loading={checking} loadingText="Checking…" onClick={() => void store.checkAgain()}>
              Check again
            </Button>
          </>
        ) : null}
      </div>
      <p className="text-xs text-muted-foreground">{ALWAYS_ON_NOTE[audience]}</p>
    </div>
  )
}
