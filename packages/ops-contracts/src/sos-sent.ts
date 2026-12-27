import { SAFETY_TERMINAL_STATUSES } from "./enums"
import type { SafetyIncidentDto } from "./types"

/**
 * The report a send that got no answer did file, if it reached us. Sending again would file it twice
 * and use up the few reports a driver may send in five minutes. The minute of slack is for a phone
 * whose clock runs a little ahead of ours.
 */
export function justSentReport<T extends Pick<SafetyIncidentDto, "type" | "status" | "created_at">>(
  reports: T[],
  type: string,
  sentAt: number,
): T | undefined {
  return reports.find(
    (r) =>
      r.type === type &&
      !(SAFETY_TERMINAL_STATUSES as readonly string[]).includes(r.status) &&
      new Date(r.created_at).getTime() >= sentAt - 60_000,
  )
}
