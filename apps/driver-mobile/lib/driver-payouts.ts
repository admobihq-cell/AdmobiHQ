import { useAuth } from "@clerk/expo"
import { useQuery } from "@tanstack/react-query"
import type { IconName, Tone } from "@workspace/mobile-ui"
import type { DriverPayoutDto } from "@workspace/ops-contracts"

import { SKIP_SIGN_IN } from "@/lib/design-preview"
import { fetchDriverPayouts } from "@/lib/driver-profile"

/** Real payout rows for Home, Earnings and Reports. */
export function useDriverPayouts() {
  const { getToken, userId } = useAuth()
  return useQuery({
    queryKey: ["driver-payouts"],
    queryFn: () => fetchDriverPayouts(getToken),
    enabled: Boolean(userId) || SKIP_SIGN_IN,
  })
}

export const plainKes = (amount: number) => amount.toLocaleString("en-KE", { maximumFractionDigits: 2 })
export const formatKes = (amount: number) => `KES ${plainKes(amount)}`

/** "8 Nov", with the year once it isn't this one. */
export function shortDate(iso: string): string {
  const at = new Date(iso)
  return at.toLocaleDateString("en-KE", {
    day: "numeric",
    month: "short",
    ...(at.getFullYear() === new Date().getFullYear() ? {} : { year: "numeric" }),
  })
}

const MONTHS = [
  "January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December",
]
/** "2026-11" → "November", with the year once it isn't this one. */
export function monthName(period: string): string {
  const year = period.slice(0, 4)
  const name = MONTHS[Number(period.slice(5, 7)) - 1] ?? period
  return year === String(new Date().getFullYear()) ? name : `${name} ${year}`
}

export type PayoutKind = "paid" | "onItsWay" | "failed"

export function payoutKind(status: string): PayoutKind {
  if (status === "settled") return "paid"
  // A status this version doesn't know is never shown as fine.
  return status === "pending" || status === "processing" ? "onItsWay" : "failed"
}

/** How a payout reads in a list: its icon, colour and words. */
export function payoutLook(p: DriverPayoutDto): { icon: IconName; tone: Tone; label: string } {
  const kind = payoutKind(p.status)
  if (kind === "paid") return { icon: "check", tone: "good", label: p.paidAt ? `Paid ${shortDate(p.paidAt)}` : "Paid" }
  if (kind === "onItsWay") return { icon: "arrow-right", tone: "money", label: "On its way" }
  return { icon: "alert-circle", tone: "bad", label: p.status === "reversed" ? "Reversed" : "Didn't go through" }
}
