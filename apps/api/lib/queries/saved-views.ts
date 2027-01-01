import { NextResponse } from "next/server"
import type { Prisma, SavedView } from "@prisma/client"

import {
  MAX_SAVED_VIEWS_PER_PAGE,
  NO_DEFAULT_VIEW,
  OPS_LISTS,
  OPS_LIST_KEYS,
  mayHaveDefaultView,
  parseId,
  readListFilters,
  unknownViewFilters,
  type ListFilters,
  type OpsListKey,
  type SavedViewDto,
  type SavedViewUpdateInput,
} from "@workspace/ops-contracts"

import { jsonError } from "@/lib/api-utils"
import { prisma } from "@/lib/prisma"

/** Ops staff and customers sign in to different Clerk apps, so an id means nothing without its audience. */
type Owner = { audience: "ops" | "customer"; clerk_user_id: string }

export const isOpsList = (page: string | null): page is OpsListKey => OPS_LIST_KEYS.includes(page as OpsListKey)

/** A role can change after a view was saved, so this is asked every time. */
export function mayOpenList(access: { role: string; permissions: readonly string[] }, list: string): boolean {
  if (!isOpsList(list)) return false
  return access.role === "admin" || access.permissions.includes(OPS_LISTS[list].permission)
}

/**
 * The stored filters, checked for shape only. An old view may hold a filter the page no longer has: it is
 * returned as it is, because the page must name what it dropped. The page and the list route both drop it.
 */
function storedQuery(value: Prisma.JsonValue): ListFilters {
  if (!value || typeof value !== "object" || Array.isArray(value)) return {}
  return Object.fromEntries(Object.entries(value).filter((entry): entry is [string, string] => typeof entry[1] === "string"))
}

const toDto = (row: SavedView): SavedViewDto => ({
  id: row.id,
  page: row.page,
  name: row.name,
  query: storedQuery(row.query),
  isDefault: row.is_default && mayHaveDefaultView(row.page),
  updatedAt: row.updated_at.toISOString(),
})

/** Filters this page doesn't have, or values an ops list doesn't know. */
function badFilters(owner: Owner, page: string, query: ListFilters): string[] {
  return owner.audience === "ops" && isOpsList(page)
    ? readListFilters(page, query).dropped
    : unknownViewFilters(owner.audience, page, query)
}
const refuseFilters = (names: string[]) => jsonError(`These filters don't work here: ${names.join(", ")}`, 400)

type Tx = Prisma.TransactionClient

/** One change at a time per person, so the limit, the names and the single default hold for a double click. */
function oneAtATime<T>(owner: Owner, work: (tx: Tx) => Promise<T>): Promise<T> {
  return prisma.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`saved-views:${owner.audience}:${owner.clerk_user_id}`}, 0))`
    return work(tx)
  })
}

const nameTaken = (tx: Tx, owner: Owner, page: string, name: string, exceptId?: number) =>
  tx.savedView.findFirst({
    where: { ...owner, page, name: { equals: name.replace(/[\\%_]/g, "\\$&"), mode: "insensitive" }, id: { not: exceptId } },
    select: { id: true },
  })
const refuseName = (page: string) =>
  jsonError(
    // Both lists of people keep their views under one key.
    page === "users"
      ? "You already have a view with that name for drivers or customers. Drivers and customers share their view names, so choose another."
      : "You already have a view with that name here. Choose another.",
    409,
  )

const clearDefault = (tx: Tx, owner: Owner, page: string) =>
  tx.savedView.updateMany({ where: { ...owner, page, is_default: true }, data: { is_default: false } })

export async function listSavedViews(owner: Owner, page: string): Promise<NextResponse> {
  const rows = await prisma.savedView.findMany({ where: { ...owner, page }, orderBy: [{ name: "asc" }, { id: "asc" }] })
  return NextResponse.json({ items: rows.map(toDto) })
}

export async function createSavedView(
  owner: Owner,
  input: { page: string; name: string; query: ListFilters; isDefault: boolean },
): Promise<NextResponse> {
  const bad = badFilters(owner, input.page, input.query)
  if (bad.length) return refuseFilters(bad)
  return oneAtATime(owner, async (tx) => {
    if ((await tx.savedView.count({ where: { ...owner, page: input.page } })) >= MAX_SAVED_VIEWS_PER_PAGE) {
      return jsonError(`You can keep ${MAX_SAVED_VIEWS_PER_PAGE} views here. Delete one first.`, 409)
    }
    if (await nameTaken(tx, owner, input.page, input.name)) return refuseName(input.page)
    if (input.isDefault) await clearDefault(tx, owner, input.page)
    const row = await tx.savedView.create({
      data: { ...owner, page: input.page, name: input.name, query: input.query, is_default: input.isDefault },
    })
    return NextResponse.json(toDto(row), { status: 201 })
  })
}

const notFound = () => jsonError("We couldn't find that view", 404)
/** Above the largest id a row can have, Postgres throws instead of finding nothing. */
const viewId = (raw: string) => {
  const id = parseId(raw)
  return id && id <= 2_147_483_647 ? id : null
}

export async function updateSavedView(
  owner: Owner,
  rawId: string,
  input: SavedViewUpdateInput,
  mayOpen: (page: string) => boolean = () => true,
): Promise<NextResponse> {
  const id = viewId(rawId)
  if (!id) return notFound()
  return oneAtATime(owner, async (tx) => {
    const view = await tx.savedView.findFirst({ where: { id, ...owner } })
    if (!view) return notFound()
    if (!mayOpen(view.page)) return jsonError("You don't have access to this list any more", 403)
    const bad = input.query ? badFilters(owner, view.page, input.query) : []
    if (bad.length) return refuseFilters(bad)
    if (input.name && (await nameTaken(tx, owner, view.page, input.name, id))) return refuseName(view.page)
    if (input.isDefault && !mayHaveDefaultView(view.page)) return jsonError(NO_DEFAULT_VIEW, 400)
    if (input.isDefault) await clearDefault(tx, owner, view.page)
    const row = await tx.savedView.update({
      where: { id },
      data: { name: input.name, query: input.query, is_default: input.isDefault },
    })
    return NextResponse.json(toDto(row))
  })
}

export async function deleteSavedView(owner: Owner, rawId: string): Promise<NextResponse> {
  const id = viewId(rawId)
  const { count } = id ? await prisma.savedView.deleteMany({ where: { id, ...owner } }) : { count: 0 }
  return count ? NextResponse.json({ success: true }) : notFound()
}
