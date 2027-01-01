import { z } from "zod"

import { listFiltersSchema, OPS_LIST_KEYS, OPS_LISTS, type ListFilters } from "./ops-lists"

/** Customer pages whose filters can be saved, and the parameters each keeps in its address. */
export const CUSTOMER_VIEW_PAGES = ["reports"] as const
export type CustomerViewPage = (typeof CUSTOMER_VIEW_PAGES)[number]

export const CUSTOMER_VIEW_FILTERS: Record<CustomerViewPage, readonly string[]> = {
  reports: ["tab", "range", "from", "to", "campaign", "market", "format", "daypart"],
}

export const MAX_SAVED_VIEWS_PER_PAGE = 30

/** A default filter would hide new SOS reports, so every plain link to that list shows them all. */
export const mayHaveDefaultView = (page: string): boolean => page !== "safety"

export const NO_DEFAULT_VIEW = "This list always opens with every report, so it has no default view"

const name = z.string().trim().min(1, "Give the view a name").max(60)

/** Filter names this page doesn't have. `PATCH` must check with this too, once it knows the view's page. */
export function unknownViewFilters(audience: "ops" | "customer", page: string, query: ListFilters): string[] {
  const known =
    audience === "ops"
      ? Object.keys(OPS_LISTS[page as keyof typeof OPS_LISTS]?.filters ?? {})
      : (CUSTOMER_VIEW_FILTERS[page as CustomerViewPage] ?? [])
  return Object.keys(query).filter((key) => !known.includes(key))
}

const createSchema = <T extends readonly [string, ...string[]]>(audience: "ops" | "customer", pages: T) =>
  z
    .strictObject({ page: z.enum(pages), name, query: listFiltersSchema, isDefault: z.boolean().default(false) })
    .superRefine((view, ctx) => {
      const unknown = unknownViewFilters(audience, view.page as string, view.query)
      if (unknown.length > 0) ctx.addIssue({ code: "custom", path: ["query"], message: `This page has no filter called ${unknown.join(", ")}` })
      if (view.isDefault && !mayHaveDefaultView(view.page as string)) ctx.addIssue({ code: "custom", path: ["isDefault"], message: NO_DEFAULT_VIEW })
    })

/** `page` is the list's key. */
export const opsSavedViewCreateSchema = createSchema("ops", OPS_LIST_KEYS)
export const customerSavedViewCreateSchema = createSchema("customer", CUSTOMER_VIEW_PAGES)
export type OpsSavedViewCreateInput = z.input<typeof opsSavedViewCreateSchema>
export type CustomerSavedViewCreateInput = z.input<typeof customerSavedViewCreateSchema>

export const savedViewUpdateSchema = z
  .strictObject({ name: name.optional(), query: listFiltersSchema.optional(), isDefault: z.boolean().optional() })
  .refine((v) => Object.values(v).some((value) => value !== undefined), "Nothing to update")
export type SavedViewUpdateInput = z.infer<typeof savedViewUpdateSchema>

/** Private to whoever saved it. It keeps the filters, never the results. */
export type SavedViewDto = { id: number; page: string; name: string; query: ListFilters; isDefault: boolean; updatedAt: string }
