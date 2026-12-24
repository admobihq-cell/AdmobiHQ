import { Pill, type Tone } from "@workspace/mobile-ui"

import { sentence } from "@/lib/sentence"

export type StatusChipVariant = "default" | "primary" | "muted" | "attention" | "progress" | "success"

const TONE: Record<StatusChipVariant, Tone> = {
  default: "neutral",
  primary: "neutral",
  muted: "neutral",
  attention: "bad",
  progress: "review",
  success: "good",
}

export function StatusChip({ label, variant = "default" }: { label: string; variant?: StatusChipVariant }) {
  return <Pill label={sentence(label)} tone={TONE[variant]} />
}
