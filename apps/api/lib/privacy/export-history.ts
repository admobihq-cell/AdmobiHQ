import type { DataExportHistoryItem } from "@workspace/ops-contracts"

import { prisma } from "@/lib/prisma"

const HISTORY_LIMIT = 50

/**
 * The caller's own past data downloads, read from the `export` audit rows the export
 * routes write. Scoped to the caller's user id on both the subject and the actor, so
 * nobody sees another person's history.
 */
export async function exportHistory(
  entityType: "advertiser_member" | "driver_profile",
  userId: string,
): Promise<DataExportHistoryItem[]> {
  const rows = await prisma.auditEvent.findMany({
    where: { action: "export", entity_type: entityType, entity_id: userId, actor_user_id: userId },
    orderBy: { created_at: "desc" },
    take: HISTORY_LIMIT,
    select: { id: true, created_at: true, actor_email: true, summary: true, metadata: true },
  })
  return rows.map((row) => ({
    id: row.id,
    at: row.created_at.toISOString(),
    by: row.actor_email,
    sections: sectionsOf(row.metadata, row.summary),
  }))
}

/** `metadata.sections` from now on; older rows only have "Downloaded their personal data (A, B)". */
function sectionsOf(metadata: unknown, summary: string): string[] {
  const listed = (metadata as { sections?: unknown } | null)?.sections
  if (Array.isArray(listed)) return listed.filter((s): s is string => typeof s === "string")
  const inSummary = summary.match(/\(([^)]*)\)\s*$/)?.[1]
  return inSummary ? inSummary.split(",").map((s) => s.trim()).filter(Boolean) : []
}
