import { redirect } from "next/navigation"

import { UsersHeading } from "@/components/users/users-heading"
import { requireOpsAdmin } from "@/lib/auth"

export default async function UsersLayout({ children }: { children: React.ReactNode }) {
  try {
    await requireOpsAdmin()
  } catch {
    redirect("/overview")
  }

  return (
    <div className="flex flex-1 flex-col gap-6">
      <UsersHeading />
      {children}
    </div>
  )
}
