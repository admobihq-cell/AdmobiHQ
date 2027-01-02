import { Pill, Text, toneColors, useUi } from "@workspace/mobile-ui"
import type { SafetyIncidentDto } from "@workspace/ops-contracts"

import { ackClock, useSecond } from "@/lib/ack-clock"

/** The running wait on an SOS nobody has acknowledged: amber, then red once it's past the target. Goes inside a line of text, or stands alone as a pill. */
export function AckClock({ incident, pill = false }: { incident: Pick<SafetyIncidentDto, "status" | "acknowledged_at" | "created_at">; pill?: boolean }) {
  const ui = useUi()
  const clock = ackClock(incident, useSecond())
  if (!clock) return null
  const tone = clock.late ? "bad" : "review"
  if (pill) return <Pill label={clock.text} tone={tone} />
  return <Text style={{ fontWeight: "600", fontVariant: ["tabular-nums"], color: toneColors(ui, tone).fg }}>{clock.text}</Text>
}
