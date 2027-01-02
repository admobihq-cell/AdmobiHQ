import { Pill, type IconName, type Tone } from "@workspace/mobile-ui"
import type { SupportCategory } from "@workspace/ops-contracts"

export const SUPPORT_TOPICS: { value: SupportCategory; label: string; icon: IconName }[] = [
  { value: "general", label: "General", icon: "help-circle" },
  { value: "billing", label: "Billing", icon: "credit-card" },
  { value: "campaign", label: "Campaign", icon: "volume-2" },
  { value: "technical", label: "Technical", icon: "tool" },
  { value: "driver", label: "Driver", icon: "truck" },
  { value: "privacy", label: "Privacy", icon: "lock" },
  { value: "other", label: "Other", icon: "more-horizontal" },
]

/** "Billing · opened 6 Nov" */
export const caseFacts = (c: { category: string; created_at: string }) =>
  [SUPPORT_TOPICS.find((t) => t.value === c.category)?.label, `opened ${shortWhen(c.created_at)}`].filter(Boolean).join(" · ")

const STATUS: Record<string, { label: string; tone: Tone }> = {
  open: { label: "With our team", tone: "neutral" },
  pending: { label: "We replied", tone: "good" },
  resolved: { label: "Resolved", tone: "neutral" },
  closed: { label: "Closed", tone: "neutral" },
}

/** Nothing more is coming on these until the customer writes again, which reopens them. */
export const isSettled = (status?: string) => status === "resolved" || status === "closed"

export function SupportStatusPill({ status }: { status: string }) {
  const { label, tone } = STATUS[status] ?? { label: status, tone: "neutral" as const }
  return <Pill tone={tone} label={label} />
}

/** "2:14 pm" today, "6 Nov" before that. */
export function shortWhen(iso: string): string {
  const at = new Date(iso)
  return at.toDateString() === new Date().toDateString()
    ? at.toLocaleTimeString("en-KE", { hour: "numeric", minute: "2-digit" })
    : at.toLocaleDateString("en-KE", { day: "numeric", month: "short" })
}
