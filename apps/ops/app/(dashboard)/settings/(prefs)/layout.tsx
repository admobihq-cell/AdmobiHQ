import type { ReactNode } from "react"
import { redirect } from "next/navigation"

import { SettingsNav } from "@/components/settings/settings-nav"
import { getOpsAccess } from "@/lib/auth"

export default async function SettingsPrefsLayout({ children }: { children: ReactNode }) {
  const access = await getOpsAccess()
  if (access.status !== "authorized") redirect("/")

  return (
    <div className="flex flex-1 flex-col gap-8">
      <div className="space-y-2">
        <h1 className="text-3xl font-semibold tracking-tight">Settings</h1>
        <p className="max-w-2xl text-sm text-muted-foreground">
          Your preferences, and how Admobi runs.
        </p>
      </div>

      <div className="flex flex-1 flex-col gap-6 lg:flex-row lg:items-start lg:gap-10">
        <SettingsNav role={access.role} permissions={access.permissions} />
        <div className="min-w-0 flex-1">{children}</div>
      </div>
    </div>
  )
}
