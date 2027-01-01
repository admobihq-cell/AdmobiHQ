import { formatDateTime } from "./format"
import type { SafetyIncidentDto } from "./types"

/** Who was alerted again because nobody answered, or null. */
export function escalationNote(incident: Pick<SafetyIncidentDto, "escalated_at" | "admins_alerted_at">): string | null {
  const notes = [
    incident.escalated_at ? `All staff alerted again ${formatDateTime(incident.escalated_at)}` : null,
    incident.admins_alerted_at ? `Admin alert sent ${formatDateTime(incident.admins_alerted_at)}` : null,
  ].filter(Boolean)
  return notes.length > 0 ? notes.join(" · ") : null
}
