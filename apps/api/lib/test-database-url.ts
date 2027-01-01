import { existsSync, readFileSync } from "node:fs"

/**
 * Database URL for the DB-backed suites: `DATABASE_URL`, or the one in .env.local (cwd = apps/api). These suites write
 * and delete rows, so a URL of any other computer is refused, above all the shared development database that .env.local
 * normally holds. Without any URL they skip: CI gives none, by design.
 */
export function testDatabaseUrl(): string | undefined {
  const url = process.env.DATABASE_URL?.trim() || urlFromFile()
  if (!url) return undefined
  const host = URL.canParse(url) ? new URL(url).hostname : "an address that can't be read"
  if (["localhost", "127.0.0.1", "[::1]"].includes(host)) return url
  throw new Error(
    `Database tests only run on a database on this computer, not on ${host}. ` +
      'Set DATABASE_URL on the same line, from apps/api: DATABASE_URL="postgresql://postgres:postgres@127.0.0.1:5432/<name>" npx vitest run <files>',
  )
}

function urlFromFile(): string | undefined {
  for (const envPath of ["../web/.env.local", ".env.local"]) {
    if (!existsSync(envPath)) continue

    const line = readFileSync(envPath, "utf8")
      .split(/\r?\n/)
      .find((l) => /^\s*DATABASE_URL\s*=/.test(l))
    if (!line) continue

    const value = line
      .replace(/^\s*DATABASE_URL\s*=\s*/, "")
      .replace(/^["']|["']$/g, "")
      .trim()
    if (value) return value
  }

  return undefined
}
