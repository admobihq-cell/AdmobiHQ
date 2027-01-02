import type { ListFilters, OpsListKey, OpsListRow, PlatformUserDto } from "@workspace/ops-contracts"

import { restrictionKinds } from "@/lib/access/account-controls"
import { getOrgNamesForClerkUsers } from "@/lib/advertiser/advertiser-org-name"
import { toAuditEventDto } from "@/lib/audit"
import { customerClerkClient } from "@/lib/customer/customer-clerk"
import { driverClerkClient } from "@/lib/driver/driver-clerk"
import { toPlatformUserDto } from "@/lib/platform-users"
import { prisma } from "@/lib/prisma"
import { advertiserOrgRows } from "@/lib/queries/advertiser-orgs"
import { campaignPage } from "@/lib/queries/campaigns"
import { serializeEntityDates } from "@/lib/queries/entities"
import {
  activityWhere,
  announcementWhere,
  cleanFilters,
  driverApplicationWhere,
  driverWhere,
  fleetWhere,
  inOrder,
  leadWhere,
  mediaKitWhere,
  safetyWhere,
  supportWhere,
  waitlistWhere,
} from "@/lib/queries/list-filters"

/** The most Clerk returns in one call. */
const CLERK_PAGE = 500

/** The list kept changing while it was read, so somebody could be missing from the file. */
export class ListChangedError extends Error {}

/** Clerk has no single read, so this pages oldest first: someone who joins meanwhile lands at the end. */
async function userRows(f: ListFilters, take: number): Promise<PlatformUserDto[] | null> {
  const customers = f.type === "customers"
  const client = customers ? customerClerkClient : driverClerkClient
  for (let attempt = 0; attempt < 2; attempt++) {
    const found = new Map<string, PlatformUserDto>()
    let total: number | null = null
    for (let offset = 0; ; offset += CLERK_PAGE) {
      const page = await client.users.getUserList({ query: f.search, limit: CLERK_PAGE, offset, orderBy: "+created_at" })
      if (page.totalCount >= take) return null
      total ??= page.totalCount
      // Someone joined or left: the pages no longer line up.
      if (page.totalCount !== total) break
      const ids = page.data.map((u) => u.id)
      const companies = customers ? await getOrgNamesForClerkUsers(ids) : null
      const restrictions = await restrictionKinds(customers ? "customer" : "driver", ids)
      for (const user of page.data)
        found.set(user.id, { ...toPlatformUserDto(user, companies?.get(user.id) ?? null), restriction: restrictions.get(user.id) ?? null })
      if (offset + CLERK_PAGE >= page.totalCount || page.data.length === 0) break
    }
    if (found.size === total) return [...found.values()].reverse()
  }
  throw new ListChangedError()
}

/**
 * One read per list, so no row can repeat or go missing halfway. Except campaigns, oldest first: their count and two
 * groups are separate reads (`campaignPage`), so one that changes group in between can.
 */
const ROWS: { [K in OpsListKey]: (f: ListFilters, take: number) => Promise<OpsListRow<K>[] | null> } = {
  leads: async (f, take) => serializeEntityDates(await prisma.lead.findMany({ where: leadWhere(f), orderBy: inOrder(), take })),
  fleet: async (f, take) => serializeEntityDates(await prisma.fleetPartner.findMany({ where: fleetWhere(f), orderBy: inOrder(), take })),
  drivers: async (f, take) => serializeEntityDates(await prisma.driver.findMany({ where: driverWhere(f), orderBy: inOrder(), take })),
  waitlist: async (f, take) => serializeEntityDates(await prisma.waitlistEntry.findMany({ where: waitlistWhere(f), orderBy: inOrder(), take })),
  media_kit: async (f, take) => serializeEntityDates(await prisma.mediaKitRequest.findMany({ where: mediaKitWhere(f), orderBy: inOrder(), take })),
  campaigns: (f, take) => campaignPage(f, { take }),
  driver_applications: async (f, take) =>
    (
      await prisma.driverProfile.findMany({
        where: driverApplicationWhere(f),
        orderBy: inOrder(),
        take,
        select: { id: true, full_name: true, phone: true, city: true, status: true, submitted_at: true, created_at: true },
      })
    ).map((row) => ({ ...row, submitted_at: row.submitted_at?.toISOString() ?? null, created_at: row.created_at.toISOString() })),
  advertiser_orgs: (f, take) => advertiserOrgRows(f, { take, owners: false }),
  safety: async (f, take) =>
    serializeEntityDates(
      await prisma.safetyIncident.findMany({
        where: safetyWhere(f),
        omit: { logged_by_clerk_id: true, client_request_id: true },
        orderBy: inOrder(),
        take,
        include: { _count: { select: { photos: true } } },
      }),
    ).map(({ _count, driver_clerk_user_id, ...row }) => ({
      ...row,
      has_account: driver_clerk_user_id !== null,
      photo_count: _count.photos,
    })) as OpsListRow<"safety">[],
  support: async (f, take) =>
    serializeEntityDates(
      await prisma.supportCase.findMany({ where: supportWhere(f), orderBy: inOrder(), take }),
    ) as OpsListRow<"support">[],
  announcements: async (f, take) =>
    serializeEntityDates(
      await prisma.announcementBroadcast.findMany({ where: announcementWhere(f), orderBy: inOrder(), take }),
    ) as OpsListRow<"announcements">[],
  activity: async (f, take) =>
    (await prisma.auditEvent.findMany({ where: activityWhere(f), orderBy: inOrder(), take })).map(toAuditEventDto),
  users: userRows,
}

/** Everything that matches, newest first, or null when that is more than `max` rows. */
export async function exportRows<K extends OpsListKey>(list: K, filters: ListFilters, max: number): Promise<OpsListRow<K>[] | null> {
  // One more than may go in the file tells "exactly full" from "too many".
  const rows = await ROWS[list](cleanFilters(list, filters), max + 1)
  return rows && rows.length <= max ? rows : null
}
