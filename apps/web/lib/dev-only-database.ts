/**
 * Guard for scripts that must only ever write to a dev database (sample content).
 * Returns why the run is refused, or null when it's safe.
 */

/** Neon host without the "-pooler" suffix, so pooled and direct URLs of one database compare equal. */
function databaseHost(url: string): string | null {
  try {
    return new URL(url).hostname.replace(/-pooler(?=\.)/, "").toLowerCase()
  } catch {
    return null
  }
}

export function prodDatabaseRefusal({
  databaseUrl,
  prodDatabaseUrl,
  env,
}: {
  databaseUrl: string | undefined
  /** DATABASE_URL from .env.production.local, when that file exists. */
  prodDatabaseUrl: string | undefined
  env: Record<string, string | undefined>
}): string | null {
  if (!databaseUrl?.trim()) return "DATABASE_URL is not set."
  if (env.VERCEL_ENV === "production" || env.NODE_ENV === "production") {
    return "Refusing to run in a production environment."
  }
  const host = databaseHost(databaseUrl)
  if (prodDatabaseUrl && host && host === databaseHost(prodDatabaseUrl)) {
    return `Refusing to write sample content: ${host} is the production database.`
  }
  return null
}
