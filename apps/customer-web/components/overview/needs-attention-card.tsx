"use client"

import Link from "next/link"
import type { AttentionItem } from "@workspace/ops-contracts/attention"

import { ActionQueue } from "@workspace/ui/components/dashboard/action-queue"
import { DashboardCard } from "@workspace/ui/components/dashboard/dashboard-card"

export function NeedsAttentionCard({ items }: { items: AttentionItem[] }) {
  return (
    <DashboardCard title="Needs attention" description="Funding and campaigns that need a decision">
      <ActionQueue items={items.slice(0, 6)} empty="Nothing needs your attention." LinkComponent={Link} />
    </DashboardCard>
  )
}
