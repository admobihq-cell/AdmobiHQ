"use client"

import type { AccountTimelineItemDto } from "@workspace/ops-contracts"

import { StaffEmail } from "@/components/staff-email"
import { SectionCard } from "@/components/ui/section-card"
import { formatDateTime } from "@/lib/format"

/** Everything staff did and what happened on the account, newest first. Holds private reasons, so admins only. */
export function StaffHistoryCard({ title = "History", timeline }: { title?: string; timeline: AccountTimelineItemDto[] }) {
  return (
    <SectionCard title={title} flush contentClassName="max-h-[520px] overflow-y-auto">
      <ol className="divide-y">
        {timeline.map((item) => (
          <li key={item.id} className="space-y-0.5 px-4 py-3">
            <p className="text-sm font-medium leading-snug [overflow-wrap:anywhere]">{item.title}</p>
            {item.detail ? <p className="whitespace-pre-line text-sm text-muted-foreground [overflow-wrap:anywhere]">{item.detail}</p> : null}
            <p className="text-xs text-muted-foreground [overflow-wrap:anywhere]">
              {item.actorEmail ? (
                <>
                  <StaffEmail email={item.actorEmail} />,{" "}
                </>
              ) : null}
              {formatDateTime(item.at)}
            </p>
          </li>
        ))}
      </ol>
    </SectionCard>
  )
}
