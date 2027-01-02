import type { JourneyStep, Tone } from "@workspace/mobile-ui"
import { BRIEF_NEXT_STEP, briefCompleteness, type CampaignDto, type StatusTone } from "@workspace/ops-contracts"
import { flightOf, flightRange } from "@workspace/ops-contracts/campaign-flight"

/** How a campaign reads in the app. Statuses and dates decide it; nothing here is stored. */

type Statused = Pick<CampaignDto, "status" | "flight_phase">

export const sentBack = (c: Pick<CampaignDto, "status">) =>
  c.status === "rejected" || c.status === "changes_requested"

export function campaignPill(c: Statused): { label: string; tone: Tone } {
  switch (c.status) {
    case "submitted":
      return { label: "In review", tone: "review" }
    case "changes_requested":
      return { label: "Needs changes", tone: "bad" }
    case "rejected":
      return { label: "Not approved", tone: "bad" }
    case "cancelled":
      return { label: "Withdrawn", tone: "neutral" }
    case "approved":
      return {
        live: { label: "Live", tone: "good" as const },
        scheduled: { label: "Scheduled", tone: "good" as const },
        completed: { label: "Completed", tone: "neutral" as const },
        unscheduled: { label: "Approved", tone: "good" as const },
      }[c.flight_phase]
    default:
      return { label: "Draft", tone: "neutral" }
  }
}

/** Draft, In review, Approved, Live. Null once withdrawn: it isn't going anywhere. */
export function campaignJourney(c: Statused): JourneyStep[] | null {
  if (c.status === "cancelled") return null
  const back = sentBack(c)
  const approved = c.status === "approved"
  const started = approved && (c.flight_phase === "live" || c.flight_phase === "completed")
  return [
    { label: "Draft", state: c.status === "draft" ? "current" : "done" },
    {
      label: c.status === "changes_requested" ? "Changes" : c.status === "rejected" ? "Not approved" : "In review",
      state: approved ? "done" : c.status === "draft" ? "todo" : "current",
      tone: back ? "bad" : c.status === "submitted" ? "review" : undefined,
    },
    { label: "Approved", state: started ? "done" : approved ? "current" : "todo" },
    {
      label: c.flight_phase === "completed" && approved ? "Completed" : "Live",
      state: started ? (c.flight_phase === "live" ? "current" : "done") : "todo",
      tone: c.flight_phase === "live" ? "good" : undefined,
    },
  ]
}

export const FORMAT_NAMES: Record<string, string> = {
  taxi_top: "Taxi tops",
  delivery_bike: "Delivery bikes",
  both: "Taxi tops and bikes",
}

export function campaignPlace(c: Pick<CampaignDto, "market" | "format">): string {
  return [c.market ?? "No market yet", FORMAT_NAMES[c.format] ?? c.format].join(" · ")
}

const days = (n: number) => `${n} day${n === 1 ? "" : "s"}`

/** The second line of a campaign: dates once there are any, and where it stands. */
export function campaignMoment(c: CampaignDto): string {
  const flight = flightOf(c.starts_on, c.ends_on)
  const range = flight.kind === "unscheduled" ? null : flightRange(c.starts_on, c.ends_on)
  switch (c.status) {
    case "submitted":
      return [range, "with our team"].filter(Boolean).join(" · ")
    case "approved":
      if (flight.kind === "running") return `${range} · day ${flight.day} of ${flight.totalDays}`
      if (flight.kind === "upcoming") return `${range} · starts in ${days(flight.startsInDays)}`
      return range ?? "Dates not set"
    case "changes_requested":
      return "See what to change"
    case "rejected":
      return "See why"
    case "draft": {
      const { missing } = briefCompleteness({ ...c, creative_count: c.creatives.length })
      // The phone asks for artwork before dates and budget; the website asks after.
      const next = missing.find((part) => part !== "budget" && part !== "dates") ?? missing[0]
      return next ? `Next: ${BRIEF_NEXT_STEP[next]}` : "Ready to send for review"
    }
    default:
      return range ?? "Withdrawn"
  }
}

/** Budgets cross the wire as decimal strings. */
export const budgetOf = (c: Pick<CampaignDto, "budget_kes">) => (c.budget_kes ? Number(c.budget_kes) : null)

export const plainKes = (value: number) => value.toLocaleString("en-KE", { maximumFractionDigits: 0 })

export function uiTone(tone: StatusTone): Tone {
  return tone === "serious" ? "bad" : tone === "warning" ? "review" : tone
}
