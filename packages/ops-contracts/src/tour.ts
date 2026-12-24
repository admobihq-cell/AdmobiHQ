/**
 * Who has finished a product tour. Kept on the Clerk user's `unsafeMetadata` under `tours.<app>`, so
 * it follows the account to every browser and phone. Shared by the web and mobile tours; each app
 * has its own key ("customer", "customer-mobile"), because the screens differ.
 */
type Metadata = Record<string, unknown>

function isRecord(value: unknown): value is Metadata {
  return typeof value === "object" && value !== null && !Array.isArray(value)
}

export function accountTourCompleted(metadata: Metadata | undefined, app: string): boolean {
  const tours = metadata?.tours
  return isRecord(tours) && isRecord(tours[app])
}

/** Clerk's frontend `user.update` replaces unsafeMetadata wholesale, so the new
 * value must carry every key already there (companyName, other apps' tours). */
export function withTourCompleted(metadata: Metadata | undefined, app: string, completedAt: string): Metadata {
  const base = metadata ?? {}
  const tours = isRecord(base.tours) ? base.tours : {}
  return { ...base, tours: { ...tours, [app]: { completedAt } } }
}
