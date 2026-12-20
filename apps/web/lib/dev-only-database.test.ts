import { describe, expect, it } from "vitest"

import { prodDatabaseRefusal } from "./dev-only-database"

const dev = "postgresql://u:p@ep-dev-123-pooler.c-8.us-east-1.aws.neon.tech/neondb?sslmode=require"
const prod = "postgresql://u:p@ep-prod-456-pooler.c-8.us-east-1.aws.neon.tech/neondb?sslmode=require"

describe("prodDatabaseRefusal", () => {
  it("allows the dev database", () => {
    expect(prodDatabaseRefusal({ databaseUrl: dev, prodDatabaseUrl: prod, env: {} })).toBeNull()
  })

  it("refuses the prod database host, pooled or direct", () => {
    expect(prodDatabaseRefusal({ databaseUrl: prod, prodDatabaseUrl: prod, env: {} })).toMatch(/production database/)
    const direct = prod.replace("-pooler", "")
    expect(prodDatabaseRefusal({ databaseUrl: direct, prodDatabaseUrl: prod, env: {} })).toMatch(/production database/)
  })

  it("refuses a production runtime even when the host is unknown", () => {
    expect(prodDatabaseRefusal({ databaseUrl: dev, prodDatabaseUrl: undefined, env: { VERCEL_ENV: "production" } })).toMatch(
      /production/,
    )
    expect(prodDatabaseRefusal({ databaseUrl: dev, prodDatabaseUrl: undefined, env: { NODE_ENV: "production" } })).toMatch(
      /production/,
    )
  })

  it("refuses when there is no database URL", () => {
    expect(prodDatabaseRefusal({ databaseUrl: undefined, prodDatabaseUrl: prod, env: {} })).toMatch(/DATABASE_URL/)
  })
})
