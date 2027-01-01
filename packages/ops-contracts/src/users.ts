import type { RestrictionKind } from "./account-controls"

export type PlatformUserType = "drivers" | "customers"

export type PlatformUserStatus = "active" | "banned" | "locked"

export type PlatformUserDto = {
  id: string
  name: string
  /** Advertiser's company, from their Clerk unsafeMetadata at sign-up. Always
   * null for drivers, who sign up as individuals — the ops Users page only
   * renders this column for customers. */
  company: string | null
  email: string | null
  phone: string | null
  createdAt: string
  status: PlatformUserStatus
  /** Our own block, which `status` (from Clerk) doesn't show. The strongest one, if there are several. */
  restriction?: RestrictionKind | null
}

export type PlatformUserListDto = {
  users: PlatformUserDto[]
  total: number
  hasMore: boolean
}
