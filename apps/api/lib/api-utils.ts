import { timingSafeEqual as nodeTimingSafeEqual } from "node:crypto"
import { NextResponse } from "next/server"
import { z } from "zod"

import {
  paginatedResponse,
  paginationSchema,
  parseId,
  type AdvertiserPermission,
  type OpsPermission,
  type PaginationParams,
} from "@workspace/ops-contracts"

import type { AllowRestricted } from "@/lib/access/restrictions"
import { requireOpsAdmin, requireOpsPermission, requireOpsUser } from "@/lib/auth"
import { requireDriverUser } from "@/lib/driver/driver-auth"
import {
  requireCustomerIdentity,
  requireCustomerPermission,
  requireCustomerUser,
} from "@/lib/customer/customer-auth"

export { paginatedResponse, paginationSchema, parseId }
export type { PaginationParams }

export function jsonError(message: string, status: number, issues?: unknown) {
  return NextResponse.json({ error: message, issues }, { status })
}

/** Denied requests get a log line with a fixed tag so a log alert can watch
 * for spikes (#202): 403 is a caller asking for what their role doesn't allow,
 * 401 a missing or bad token. Expired tokens make a steady trickle of 401s,
 * so alert on a spike, not on any 401. Vercel attaches the request path and
 * client IP to each log line, so the route needs no extra plumbing. */
function logDenied(response: Response): Response {
  if (response.status === 403) console.warn("[authz] 403 forbidden")
  if (response.status === 401) console.warn("[authz] 401 unauthenticated")
  return response
}

/** Every ops route repeated this same try/catch around requireOpsUser() —
 * centralized here so each route is just the two lines below instead. */
export async function requireOpsAccess(): Promise<
  | { access: Awaited<ReturnType<typeof requireOpsUser>>; error?: undefined }
  | { access?: undefined; error: NextResponse }
> {
  try {
    const access = await requireOpsUser()
    return { access }
  } catch (e) {
    if (e instanceof Response) return { error: logDenied(e) as NextResponse }
    return { error: logDenied(jsonError("Unauthorized", 401)) as NextResponse }
  }
}

/** Same as requireOpsAccess, but the caller must also hold the "admin" ops role. */
export async function requireOpsAdminAccess(): Promise<
  | { access: Awaited<ReturnType<typeof requireOpsAdmin>>; error?: undefined }
  | { access?: undefined; error: NextResponse }
> {
  try {
    const access = await requireOpsAdmin()
    return { access }
  } catch (e) {
    if (e instanceof Response) return { error: logDenied(e) as NextResponse }
    return { error: logDenied(jsonError("Unauthorized", 401)) as NextResponse }
  }
}

/** Same as requireOpsAccess, but the caller must also hold the given section permission. */
export async function requireOpsPermissionAccess(
  permission: OpsPermission | readonly OpsPermission[],
): Promise<
  | { access: Awaited<ReturnType<typeof requireOpsPermission>>; error?: undefined }
  | { access?: undefined; error: NextResponse }
> {
  try {
    const access = await requireOpsPermission(permission)
    return { access }
  } catch (e) {
    if (e instanceof Response) return { error: logDenied(e) as NextResponse }
    return { error: logDenied(jsonError("Unauthorized", 401)) as NextResponse }
  }
}

/** Same shape as requireOpsAccess, but for the driver-facing routes under
 * /v1/driver/* — any authenticated driver-Clerk user, no org/role concept. */
export async function requireDriverAccess(opts: AllowRestricted = {}): Promise<
  | { access: Awaited<ReturnType<typeof requireDriverUser>>; error?: undefined }
  | { access?: undefined; error: NextResponse }
> {
  try {
    const access = await requireDriverUser(opts)
    return { access }
  } catch (e) {
    if (e instanceof Response) return { error: logDenied(e) as NextResponse }
    return { error: logDenied(jsonError("Unauthorized", 401)) as NextResponse }
  }
}

/** Same shape as requireDriverAccess, but for the customer-facing routes —
 * any authenticated customer-Clerk user, no org/role concept. */
export async function requireCustomerAccess(opts: AllowRestricted = {}): Promise<
  | { access: Awaited<ReturnType<typeof requireCustomerUser>>; error?: undefined }
  | { access?: undefined; error: NextResponse }
> {
  try {
    const access = await requireCustomerUser(opts)
    return { access }
  } catch (e) {
    if (e instanceof Response) return { error: logDenied(e) as NextResponse }
    return { error: logDenied(jsonError("Unauthorized", 401)) as NextResponse }
  }
}

/** Same as requireCustomerAccess, but the caller must also hold the given
 * advertiser permission. Owners bypass the check inside
 * requireCustomerPermission itself. */
export async function requireCustomerPermissionAccess(
  permission: AdvertiserPermission,
  opts: AllowRestricted = {},
): Promise<
  | { access: Awaited<ReturnType<typeof requireCustomerPermission>>; error?: undefined }
  | { access?: undefined; error: NextResponse }
> {
  try {
    const access = await requireCustomerPermission(permission, opts)
    return { access }
  } catch (e) {
    if (e instanceof Response) return { error: logDenied(e) as NextResponse }
    return { error: logDenied(jsonError("Unauthorized", 401)) as NextResponse }
  }
}

/** Bearer identity only — no org bootstrap. For invite accept. */
export async function requireCustomerIdentityAccess(opts: AllowRestricted = {}): Promise<
  | { access: Awaited<ReturnType<typeof requireCustomerIdentity>>; error?: undefined }
  | { access?: undefined; error: NextResponse }
> {
  try {
    const access = await requireCustomerIdentity(opts)
    return { access }
  } catch (e) {
    if (e instanceof Response) return { error: logDenied(e) as NextResponse }
    return { error: logDenied(jsonError("Unauthorized", 401)) as NextResponse }
  }
}

/** Constant-time string comparison — safe for secrets and hashes of any
 * length. A length mismatch is always a real non-match, so it's safe to
 * short-circuit on before the constant-time comparison of the equal-length
 * remainder. */
export function timingSafeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false
  return nodeTimingSafeEqual(Buffer.from(a), Buffer.from(b))
}

export async function parseJsonBody<T>(
  req: Request,
  // Input left as `any` (rather than `z.ZodSchema<T>`, which forces Input===Output===T)
  // so schemas with `.default(...)` — where the parsed Output is narrower/required
  // than the raw Input — can still infer T as the Output type.
  schema: z.ZodType<T, any>,
): Promise<{ data: T } | { error: NextResponse }> {
  let body: unknown
  try {
    body = await req.json()
  } catch {
    return { error: jsonError("Invalid JSON", 400) }
  }

  const parsed = schema.safeParse(body)
  if (!parsed.success) {
    return {
      error: jsonError("Validation failed", 400, parsed.error.flatten()),
    }
  }

  return { data: parsed.data }
}
