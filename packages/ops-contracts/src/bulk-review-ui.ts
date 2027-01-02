import { ORG_SUSPENDED_CODE, type BulkReviewResult } from "./schemas"

/** The API refuses a batch over this (`bulkReviewSchema`), so the selection stops here. */
export const BULK_REVIEW_MAX = 100

/** "2 approved, 1 skipped (not in review), 1 skipped (organization suspended)": what ops reads after a bulk review. */
export function bulkReviewSummary(decision: "approved" | "rejected", result: BulkReviewResult): string {
  const done = result.updated.length === 0 ? `Nothing ${decision}` : `${result.updated.length} ${decision}`
  // An older API sends no code, only the words.
  const suspended = result.skipped.filter((s) => s.code === ORG_SUSPENDED_CODE || s.error.includes("organization is suspended")).length
  const other = result.skipped.length - suspended
  return [done, ...(other ? [`${other} skipped (not in review)`] : []), ...(suspended ? [`${suspended} skipped (organization suspended)`] : [])].join(", ")
}

/** In the confirmation of a bulk approval. Null when none of the chosen campaigns belongs to a suspended organization. */
export function suspendedNote(count: number, suspended: number): string | null {
  if (suspended === 0) return null
  if (suspended >= count) return "These can't be approved while their organization is suspended. Lift the suspension first."
  return `${suspended} of them ${suspended === 1 ? "belongs" : "belong"} to a suspended organization and will be skipped.`
}

/** Adds or removes `id`, leaving the original set alone. Adding past the batch limit is ignored. */
export function toggleSelection<Id extends string | number>(selected: ReadonlySet<Id>, id: Id): Set<Id> {
  const next = new Set(selected)
  if (next.has(id)) next.delete(id)
  else if (next.size < BULK_REVIEW_MAX) next.add(id)
  return next
}
