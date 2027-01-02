import type { OpsPermission, OpsRole } from "./enums"
import { OPS_MEDIA_PERMISSIONS } from "./ops-media"

export type OpsAccess = { role: OpsRole; permissions: readonly OpsPermission[] }

/** `admin` needs the role itself; a list needs any one of its permissions. */
export type OpsRule = "admin" | readonly OpsPermission[]

export function opsAllows(access: OpsAccess, rule: OpsRule | undefined): boolean {
  if (!rule || access.role === "admin") return true
  return rule !== "admin" && rule.some((p) => access.permissions.includes(p))
}

/**
 * What the ops phone app asks for before opening a screen, keyed by its route. A longer key wins, so
 * `settings/flags` is checked before `settings`. Same rules as each page of the ops web app; the API
 * checks them again on every request.
 */
export const OPS_SCREEN_RULES: Record<string, OpsRule> = {
  campaigns: ["campaigns"],
  finances: ["finances"],
  respond: ["safety", "support"],
  sos: ["safety"],
  support: ["support"],
  drivers: ["drivers"],
  "tab-drivers": ["drivers"],
  fleet: ["fleet"],
  "tab-fleet": ["fleet"],
  leads: ["leads"],
  "tab-leads": ["leads"],
  "driver-applications": ["driver_applications"],
  "advertiser-orgs": ["campaigns"],
  waitlist: ["waitlist"],
  "media-kit": ["media_kit"],
  announcements: ["announcements"],
  media: OPS_MEDIA_PERMISSIONS,
  content: ["content"],
  activity: ["activity"],
  map: ["drivers"],
  users: "admin",
  team: "admin",
  "settings/integrations": "admin",
  "settings/flags": ["flags"],
  "settings/pauses": ["flags"],
  "settings/health": "admin",
  "settings/company": "admin",
  "dashboards/campaigns": ["campaigns"],
  "dashboards/advertisers": ["campaigns"],
  "dashboards/fleet": ["drivers"],
  "dashboards/support": ["support"],
}

/** The rule for a route such as `campaigns/[id]` or `dashboards/fleet`. */
export function opsScreenRule(route: string): OpsRule | undefined {
  for (let key = route; key; key = key.includes("/") ? key.slice(0, key.lastIndexOf("/")) : "") {
    if (Object.hasOwn(OPS_SCREEN_RULES, key)) return OPS_SCREEN_RULES[key]
  }
  return undefined
}

/** In the order they're offered. Overview comes before these and Browse after. */
const ROLE_TABS = ["campaigns", "finances", "respond", "tab-drivers", "tab-fleet", "tab-leads"] as const
export type OpsTab = "dashboard" | (typeof ROLE_TABS)[number] | "browse"

/** Overview first, Browse last, and up to three tabs between them that this person may open. */
export function opsTabs(access: OpsAccess): OpsTab[] {
  return ["dashboard", ...ROLE_TABS.filter((tab) => opsAllows(access, OPS_SCREEN_RULES[tab])).slice(0, 3), "browse"]
}
