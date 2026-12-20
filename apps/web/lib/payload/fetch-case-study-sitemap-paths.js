import pg from "pg"

/**
 * Build-time case study URLs for next-sitemap. Uses Postgres directly so next-sitemap.config.js
 * does not need to boot the full Payload app. Lists nothing until a story is published, so the
 * empty index isn't submitted to search engines (it isn't linked from the nav either).
 */
export async function fetchCaseStudySitemapPaths() {
  const connectionString = process.env.DATABASE_URL?.trim()
  if (process.env.GITHUB_ACTIONS === "true" || !connectionString) {
    return []
  }

  const now = new Date().toISOString()
  const pool = new pg.Pool({ connectionString })

  try {
    const result = await pool.query(
      `SELECT slug FROM cms.case_studies
       WHERE slug IS NOT NULL
         AND (_status = 'published' OR _status IS NULL)
       ORDER BY slug`,
    )

    if (result.rows.length === 0) {
      return []
    }

    return [
      { loc: "/case-studies", changefreq: "weekly", priority: 0.8, lastmod: now },
      ...result.rows.map((row) => ({
        loc: `/case-studies/${row.slug}`,
        changefreq: "monthly",
        priority: 0.75,
        lastmod: now,
      })),
    ]
  } catch {
    return []
  } finally {
    await pool.end()
  }
}
