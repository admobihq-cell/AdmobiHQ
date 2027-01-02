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

/** What an empty SOS list says. `unacked` and `count` are the separate count of new reports, which the list can be behind on. */
export function sosEmptyText(p: { filtered: boolean; unacked: number; count: "pending" | "failed" | "known" }): string {
  if (p.filtered) return "No reports match these filters."
  if (p.unacked > 0) return "There are new reports that aren't shown here yet."
  if (p.count === "pending") return "Checking for new reports…"
  return p.count === "failed" ? "No reports loaded." : "No incidents. Good."
}
