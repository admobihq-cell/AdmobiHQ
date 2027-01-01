import {
  SAFETY_TERMINAL_STATUSES,
  formatDateTime,
  formatRelativeTime,
  type SafetyIncidentDto,
  type SupportCaseDto,
} from "@workspace/ops-contracts"
import type { Tone } from "@workspace/mobile-ui"

import { sentence } from "@/lib/sentence"

const TERMINAL = new Set<string>(SAFETY_TERMINAL_STATUSES)

export const isLive = (incident: Pick<SafetyIncidentDto, "status">) => !TERMINAL.has(incident.status)
export const needsAck = (incident: Pick<SafetyIncidentDto, "status" | "acknowledged_at">) =>
  isLive(incident) && !incident.acknowledged_at

/** Reports nobody has acknowledged come first: nothing new may go unseen. Otherwise the API's order. */
export const ackFirst = (incidents: SafetyIncidentDto[]) =>
  [...incidents].sort((a, b) => Number(needsAck(b)) - Number(needsAck(a)))

export function incidentLook(incident: Pick<SafetyIncidentDto, "status" | "acknowledged_at">): { label: string; tone: Tone } {
  if (needsAck(incident)) return { label: "Not acknowledged", tone: "bad" }
  if (incident.status === "resolved") return { label: "Resolved", tone: "good" }
  if (incident.status === "cancelled") return { label: "Cancelled by the driver", tone: "neutral" }
  return { label: sentence(incident.status), tone: "review" }
}

/** Who was alerted again because nobody answered. */
export const escalationNotes = (incident: Pick<SafetyIncidentDto, "escalated_at" | "admins_alerted_at">): string[] => [
  ...(incident.escalated_at ? [`All staff alerted again ${formatDateTime(incident.escalated_at)}`] : []),
  ...(incident.admins_alerted_at ? [`Every admin alerted ${formatDateTime(incident.admins_alerted_at)}`] : []),
]

/** When it was last escalated: "Escalated at 14:03", in Nairobi. */
export function escalatedAt(incident: Pick<SafetyIncidentDto, "escalated_at" | "admins_alerted_at">): string | null {
  const last = incident.admins_alerted_at ?? incident.escalated_at
  if (!last) return null
  return `Escalated at ${new Date(last).toLocaleTimeString("en-GB", { timeZone: "Africa/Nairobi", hour: "2-digit", minute: "2-digit" })}`
}

/** An open case is waiting on ops; a pending one has been answered. */
export function caseLook(status: string): { label: string; tone: Tone } {
  if (status === "open") return { label: "Waiting for you", tone: "bad" }
  if (status === "pending") return { label: "Waiting on them", tone: "review" }
  if (status === "resolved") return { label: "Resolved", tone: "good" }
  return { label: sentence(status), tone: "neutral" }
}

/** Who a case came from, by the app they wrote from. */
export function caseFrom(item: Pick<SupportCaseDto, "channel" | "contact_name">): string {
  const who = item.channel.startsWith("driver") ? "Driver" : item.channel.startsWith("customer") ? "Advertiser" : "Website"
  return `${who} · ${item.contact_name}`
}

/** "4m ago" to "4m", for the end of a row. */
export const ago = (iso: string) => formatRelativeTime(iso).replace(/ ago$/, "")
