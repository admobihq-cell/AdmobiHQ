"use client"

import { useRef } from "react"
import { BellRing, Mail, Smartphone } from "lucide-react"

import {
  describeAnnouncementTargets,
  OUTREACH_CHANNELS,
  type AnnouncementDto,
  type OutreachChannel,
  type OutreachIntent,
} from "@workspace/ops-contracts"

import { Button } from "@workspace/ui/components/button"
import { Checkbox } from "@workspace/ui/components/checkbox"
import { cn } from "@workspace/ui/lib/utils"

export const INTENT_LABELS: Record<OutreachIntent, string> = {
  dormant: "Dormant account",
  short_of_funds: "Short of funds",
  rejected_repeatedly: "Rejected repeatedly",
  spend_down: "Spend down",
  general: "General check-in",
}

export const CHANNEL_OPTIONS: Record<
  OutreachChannel,
  { label: string; hint: string; Icon: typeof Mail }
> = {
  in_app: { label: "In-app notice", hint: "Web bell and app inbox", Icon: BellRing },
  push: { label: "Push", hint: "Customer mobile app", Icon: Smartphone },
  email: { label: "Email", hint: "Replies reach support", Icon: Mail },
}

export function describeChannels(channels: readonly string[]): string {
  return channels.map((c) => CHANNEL_OPTIONS[c as OutreachChannel]?.label ?? c).join(" · ") || "None"
}

/** The history's Target column: apps for a whole-app send, organizations for outreach. */
export function describeAudience(a: Pick<AnnouncementDto, "audience" | "org_ids" | "member_scope" | "target_apps">): string {
  if (a.audience !== "orgs") return describeAnnouncementTargets(a.target_apps)
  const count = a.org_ids?.length ?? 0
  const who = a.member_scope === "everyone" ? "everyone" : "owners & admins"
  return `${count} ${count === 1 ? "organization" : "organizations"} · ${who}`
}

export function CharCount({ value, max }: { value: string; max: number }) {
  return (
    <span
      className={cn(
        "text-xs tabular-nums text-muted-foreground",
        max - value.length <= 10 && "font-medium text-primary",
      )}
    >
      {value.length}/{max}
    </span>
  )
}

const TOKENS = [
  { token: "{{first_name}}", label: "First name" },
  { token: "{{org_name}}", label: "Organisation" },
]

export function PlaceholderChips({ onInsert, id }: { onInsert: (token: string) => void; id?: string }) {
  return (
    <div id={id} className="flex flex-wrap items-center gap-1.5">
      <span className="text-xs text-muted-foreground">Personalise:</span>
      {TOKENS.map(({ token, label }) => (
        <Button
          key={token}
          type="button"
          variant="outline"
          size="xs"
          className="font-normal"
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => onInsert(token)}
        >
          + {label}
        </Button>
      ))}
    </div>
  )
}

/** Same bordered check-card the app picker uses, one per channel. */
export function ChannelPicker({
  value,
  onChange,
}: {
  value: OutreachChannel[]
  onChange: (next: OutreachChannel[]) => void
}) {
  return (
    <fieldset className="flex flex-col gap-2">
      <legend className="mb-2 text-sm font-medium">Channels</legend>
      <div className="grid gap-2 sm:grid-cols-3">
        {OUTREACH_CHANNELS.map((channel) => {
          const { label, hint, Icon } = CHANNEL_OPTIONS[channel]
          const checked = value.includes(channel)
          return (
            <label
              key={channel}
              className={cn(
                "flex cursor-pointer items-center gap-2.5 rounded-lg border px-3 py-2.5 transition-colors hover:bg-muted/50",
                checked && "border-primary/60 bg-primary/5 hover:bg-primary/10",
              )}
            >
              <Checkbox
                checked={checked}
                onCheckedChange={(next) =>
                  onChange(
                    next === true
                      ? OUTREACH_CHANNELS.filter((c) => c === channel || value.includes(c))
                      : value.filter((c) => c !== channel),
                  )
                }
              />
              <span className="min-w-0">
                <span className="block truncate text-sm font-medium">{label}</span>
                <span className="flex items-center gap-1 text-xs text-muted-foreground">
                  <Icon className="size-3 shrink-0" aria-hidden />
                  <span className="truncate">{hint}</span>
                </span>
              </span>
            </label>
          )
        })}
      </div>
      {value.length === 0 ? <p className="text-xs text-destructive">Pick at least one channel.</p> : null}
    </fieldset>
  )
}

type TokenField = { name: string; value: string; set: (next: string) => void; max?: number }

/**
 * Lets the "+ First name" chips drop a placeholder at the caret of whichever of these
 * fields was focused last. `ref(name)` and `focus(name)` go on each input.
 */
export function useTokenInsertion(fields: TokenField[], initial: string) {
  const els = useRef<Record<string, HTMLInputElement | HTMLTextAreaElement | null>>({})
  const last = useRef(initial)

  return {
    ref: (name: string) => (el: HTMLInputElement | HTMLTextAreaElement | null) => {
      els.current[name] = el
    },
    focus: (name: string) => () => {
      last.current = name
    },
    insert: (token: string) => {
      const field = fields.find((f) => f.name === last.current) ?? fields[0]!
      const el = els.current[field.name]
      const start = el?.selectionStart ?? field.value.length
      const end = el?.selectionEnd ?? field.value.length
      const next = field.value.slice(0, start) + token + field.value.slice(end)
      if (field.max && next.length > field.max) return
      field.set(next)
      requestAnimationFrame(() => {
        el?.focus()
        el?.setSelectionRange(start + token.length, start + token.length)
      })
    },
  }
}
