import { PAUSE_KEYS, pauseRowKey, toPauseDtos, type PauseDto } from "@workspace/ops-contracts"

import { prisma } from "@/lib/prisma"

export async function listPauses(): Promise<PauseDto[]> {
  return toPauseDtos(await prisma.platformFlag.findMany({ where: { key: { in: PAUSE_KEYS.map(pauseRowKey) } } }))
}
