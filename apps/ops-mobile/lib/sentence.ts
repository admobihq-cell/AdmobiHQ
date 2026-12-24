import { formatLabel } from "@workspace/ops-contracts"

/** "in_progress" to "In progress". `formatLabel` leaves the capital to the web's CSS. */
export function sentence(value: string | null | undefined): string {
  const words = formatLabel(value ?? "")
  return words.charAt(0).toUpperCase() + words.slice(1)
}

const BUDGET: Record<string, string> = {
  under_50k: "Under KES 50k",
  "50k_150k": "KES 50k–150k",
  "150k_500k": "KES 150k–500k",
  "500k_plus": "Over KES 500k",
}

/** A lead's budget range in words. Only "50k 150k" is left of it otherwise. */
export const budgetLabel = (range: string) => BUDGET[range] ?? sentence(range)
