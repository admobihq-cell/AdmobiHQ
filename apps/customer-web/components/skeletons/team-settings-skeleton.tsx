import { Skeleton } from "@workspace/ui/components/skeleton"

import { SettingsCard } from "@/components/settings/settings-card"

/** Matches team-settings-view.tsx — organization card, billing card, members list. */
export function TeamSettingsSkeleton({ rows = 4 }: { rows?: number }) {
  return (
    <div className="space-y-6">
      <Skeleton className="h-32 w-full rounded-lg" />

      <SettingsCard
        title={<Skeleton className="h-5 w-24" />}
        bodyClassName="p-0"
      >
        <ul className="divide-y">
          {Array.from({ length: rows }).map((_, i) => (
            <li key={i} className="flex items-center gap-4 px-6 py-4">
              <Skeleton className="size-8 shrink-0 rounded-full" />
              <div className="flex-1 space-y-1.5">
                <Skeleton className="h-3.5 w-32" />
                <Skeleton className="h-3 w-40" />
              </div>
              <Skeleton className="h-9 w-36 rounded-lg" />
            </li>
          ))}
        </ul>
      </SettingsCard>

      {[1, 2].map((fields) => (
        <SettingsCard
          key={fields}
          split
          title={<Skeleton className="h-5 w-36" />}
          footer={<Skeleton className="h-8 w-28 rounded-lg" />}
        >
          <div className="grid gap-4 sm:grid-cols-2">
            {Array.from({ length: fields }).map((_, i) => (
              <div key={i} className="space-y-1.5">
                <Skeleton className="h-3.5 w-28" />
                <Skeleton className="h-9 w-full rounded-lg" />
              </div>
            ))}
          </div>
        </SettingsCard>
      ))}
    </div>
  )
}
