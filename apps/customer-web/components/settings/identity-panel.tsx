import type { ReactNode } from "react"

import { SETTINGS_SURFACE } from "@/components/settings/settings-card"

export const AVATAR_TONES = ["bg-chart-1", "bg-chart-2", "bg-chart-3", "bg-chart-4", "bg-chart-5"]

/**
 * Who this page is about, drawn as a lit taxi-top screen: the one loud element on
 * a settings page. Stays dark in both themes, because a screen is.
 */
export function IdentityPanel({
  leading,
  title,
  subtitle,
  action,
  children,
}: {
  leading?: ReactNode
  title: ReactNode
  subtitle?: ReactNode
  action?: ReactNode
  /** Sits below the screen, on the card surface. */
  children?: ReactNode
}) {
  return (
    <div className={`overflow-hidden rounded-lg bg-card ${SETTINGS_SURFACE}`}>
      <div className="relative m-1.5 rounded-md bg-[oklch(0.21_0.028_268)] text-white ring-1 ring-white/10 dark:bg-[oklch(0.13_0.018_268)]">
        <div
          aria-hidden
          className="absolute inset-0 rounded-md bg-[radial-gradient(oklch(0.75_0.14_52/0.6)_1.2px,transparent_1.8px)] bg-size-[8px_8px] mask-[linear-gradient(100deg,transparent_62%,black)]"
        />
        <div className="relative flex flex-wrap items-center gap-4 px-6 py-8">
          {leading}
          <div className="min-w-0 flex-1 basis-48 space-y-1">
            <div className="truncate text-2xl font-semibold tracking-tight sm:text-3xl">{title}</div>
            {subtitle ? <div className="text-sm text-white/70">{subtitle}</div> : null}
          </div>
          {action}
        </div>
      </div>
      {children}
    </div>
  )
}
