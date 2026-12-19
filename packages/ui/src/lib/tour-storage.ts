/**
 * "Has this user seen the product tour", stored on the account so it follows
 * the user to every browser and device. It lives in Clerk `unsafeMetadata`
 * under `tours.<app>` (the same place advertisers' companyName lives), so no
 * backend model is needed. localStorage is kept as a fallback for when the
 * account write fails, and as a backfill source: a browser that finished the
 * tour before the account record existed copies it up on the next load.
 *
 * A replay from Settings never touches this: only the automatic first-run tour
 * marks itself done.
 */

type Metadata = Record<string, unknown>

/** The slice of Clerk's UserResource this needs. Structural, so packages/ui
 * doesn't depend on Clerk. */
export type TourAccount = {
  id: string
  unsafeMetadata: Metadata
  update: (params: { unsafeMetadata: Metadata }) => Promise<unknown>
}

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

function tourStorageKey(app: string, userId: string): string {
  return `admobi.tour.${app}.${userId}`
}

export function readLocalTourCompleted(app: string, userId: string): boolean {
  if (typeof window === "undefined") return false
  try {
    return window.localStorage.getItem(tourStorageKey(app, userId)) !== null
  } catch {
    return false
  }
}

function writeLocalTourCompleted(app: string, userId: string, completedAt: string): void {
  if (typeof window === "undefined") return
  try {
    window.localStorage.setItem(tourStorageKey(app, userId), JSON.stringify({ completed: true, completedAt }))
  } catch {
    // Storage blocked (e.g. Safari private mode): the account record still holds.
  }
}

export function isTourCompleted(account: TourAccount, app: string): boolean {
  return accountTourCompleted(account.unsafeMetadata, app) || readLocalTourCompleted(app, account.id)
}

export async function markTourCompleted(account: TourAccount, app: string): Promise<void> {
  const completedAt = new Date().toISOString()
  writeLocalTourCompleted(app, account.id, completedAt)
  if (accountTourCompleted(account.unsafeMetadata, app)) return
  try {
    await account.update({ unsafeMetadata: withTourCompleted(account.unsafeMetadata, app, completedAt) })
  } catch {
    // Offline or Clerk hiccup: localStorage covers this browser, and the
    // backfill on the next load retries the account write.
  }
}
