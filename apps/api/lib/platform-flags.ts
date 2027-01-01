import type { PlatformFlagKey } from "@workspace/ops-contracts"

import { prisma } from "@/lib/prisma"

/** Switches a flag and, the first time it goes on, records that as its launch date. The upsert locks the row, so two at once agree. */
export function setPlatformFlag(key: PlatformFlagKey, enabled: boolean, email: string) {
  return prisma.$transaction(async (tx) => {
    const flag = await tx.platformFlag.upsert({
      where: { key },
      create: { key, enabled, updated_by_email: email },
      update: { enabled, updated_by_email: email },
    })
    if (!enabled || flag.first_enabled_at) return flag
    return tx.platformFlag.update({ where: { key }, data: { first_enabled_at: new Date() } })
  })
}

/** When this was first switched on, or null while it is off. Jobs send nothing about anything from before it. */
export async function flagLaunchedAt(key: PlatformFlagKey): Promise<Date | null> {
  const flag = await prisma.platformFlag.findUnique({ where: { key }, select: { enabled: true, first_enabled_at: true } })
  return flag?.enabled ? flag.first_enabled_at : null
}
