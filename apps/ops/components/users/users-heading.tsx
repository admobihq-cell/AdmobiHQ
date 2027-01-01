"use client"

import { usePathname } from "next/navigation"

import { UsersTabs } from "@/components/users/users-tabs"

/** Above the three lists. One person's page has a heading of its own. */
export function UsersHeading() {
  if (/^\/users\/(customers|drivers)\/./.test(usePathname())) return null
  return (
    <>
      <div className="space-y-2">
        <h1 className="text-3xl font-semibold tracking-tight">Users</h1>
        <p className="max-w-2xl text-sm text-muted-foreground">
          Everyone with an account across the platform — drivers, customers, and ops admins.
        </p>
      </div>
      <UsersTabs />
    </>
  )
}
