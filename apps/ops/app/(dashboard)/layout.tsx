import { redirect } from "next/navigation"

import { PauseStrip } from "@/components/settings/pause-strip"
import { OpsShell } from "@/components/shell/ops-shell"
import { requireOpsUser } from "@/lib/auth"
import {
  getPendingCampaignsCount,
  getPendingDriverApplicationsCount,
} from "@/lib/queries/entities"
import { getUnseenPaymentsCount } from "@/lib/queries/finance"
import { listPauses } from "@/lib/queries/pauses"

export default async function DashboardLayout({
  children,
}: {
  children: React.ReactNode
}) {
  let access: Awaited<ReturnType<typeof requireOpsUser>>
  try {
    access = await requireOpsUser()
  } catch {
    redirect("/")
  }

  const userName = access.user.fullName ?? access.email
  const can = (permission: "driver_applications" | "campaigns" | "finances") =>
    access.role === "admin" || access.permissions.includes(permission)

  // Only count what this user can actually see — a member without the
  // permission shouldn't cost a Neon query for a badge they'll never render.
  const [driverApplications, campaigns, unseenPayments, pauses] = await Promise.all([
    can("driver_applications") ? getPendingDriverApplicationsCount() : 0,
    can("campaigns") ? getPendingCampaignsCount() : 0,
    can("finances") ? getUnseenPaymentsCount().catch(() => 0) : 0,
    // The console must open even if this can't be read.
    listPauses().catch(() => []),
  ])

  return (
    <OpsShell
      role={access.role}
      permissions={access.permissions}
      userName={userName}
      orgName={access.orgName}
      userId={access.user.id}
      pendingCounts={{
        "/driver-applications": driverApplications,
        "/campaigns": campaigns,
        "/finances": unseenPayments,
      }}
      notice={
        <PauseStrip
          pauses={pauses.filter((pause) => pause.paused)}
          canManage={access.role === "admin" || access.permissions.includes("flags")}
        />
      }
    >
      {children}
    </OpsShell>
  )
}
