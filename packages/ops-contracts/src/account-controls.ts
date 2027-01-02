import { z } from "zod"

import { nairobiDay } from "./analytics"
import type { OpsPermission } from "./enums"
import type { PlatformUserDto, PlatformUserType } from "./users"

/** Who a restriction or note is about. People are keyed by Clerk user id, an organization by its id as text. */
export const ACCOUNT_SUBJECTS = ["customer", "driver", "org"] as const
export type AccountSubject = (typeof ACCOUNT_SUBJECTS)[number]

/** The `/v1/users/[type]/…` routes say "customers" and "drivers". */
export const SUBJECT_OF_USER_TYPE: Record<PlatformUserType, AccountSubject> = { customers: "customer", drivers: "driver" }

export const RESTRICTION_KINDS = ["ban", "suspend", "payout_hold"] as const
export type RestrictionKind = (typeof RESTRICTION_KINDS)[number]

export const RESTRICTION_LABELS: Record<RestrictionKind, string> = {
  ban: "Banned",
  suspend: "Suspended",
  payout_hold: "Payouts on hold",
}

export const SUBJECT_RESTRICTIONS: Record<AccountSubject, readonly RestrictionKind[]> = {
  customer: ["ban", "suspend"],
  driver: ["ban", "suspend", "payout_hold"],
  org: ["suspend"],
}

/** Placing and lifting a payout hold needs `payouts`. Everything else is for admins. */
export const restrictionPermission = (kind: RestrictionKind): OpsPermission | "admin" => (kind === "payout_hold" ? "payouts" : "admin")

const reason = z.string().trim().min(3, "Say why, so the team knows").max(1000)
const publicMessage = z.string().trim().min(3, "Write what they will read").max(500)
/** What ops typed to confirm. The API compares it with the name or email. */
const confirm = z.string().trim().min(1, "Type the name to confirm").max(200)

/** What ops types to confirm something about an organization. One made for a person who gave no company has no name yet. */
export const orgConfirmName = (org: { id: number; name: string }): string => org.name.trim() || `Organization #${org.id}`

/** `endsOn` is the first day they are allowed back. */
export const restrictionCreateSchema = (subject: AccountSubject) =>
  z
    .discriminatedUnion("kind", [
      z.strictObject({ kind: z.literal("ban"), reason, publicMessage, confirm }),
      z.strictObject({ kind: z.literal("suspend"), reason, publicMessage, confirm, endsOn: z.iso.date().nullable().default(null) }),
      z.strictObject({ kind: z.literal("payout_hold"), reason }),
    ])
    .superRefine((value, ctx) => {
      if (!SUBJECT_RESTRICTIONS[subject].includes(value.kind)) {
        ctx.addIssue({ code: "custom", path: ["kind"], message: "That can't be used here" })
      }
      // An organization can be suspended with no end; a person without one is a ban.
      if (value.kind === "suspend" && subject !== "org" && !value.endsOn) {
        ctx.addIssue({ code: "custom", path: ["endsOn"], message: "Choose when it ends" })
      }
      // One that has already ended would block nobody, and look as if it had worked.
      if (value.kind === "suspend" && value.endsOn && value.endsOn <= nairobiDay(new Date())) {
        ctx.addIssue({ code: "custom", path: ["endsOn"], message: "Choose a day after today" })
      }
    })
export type RestrictionCreateInput = z.input<ReturnType<typeof restrictionCreateSchema>>

/** Midnight in Nairobi at the start of that day. */
export const suspensionEndsAt = (endsOn: string): Date => new Date(`${endsOn}T00:00:00+03:00`)

/** `confirm` is needed to lift anything but a payout hold; the API knows which it is. */
export const restrictionLiftSchema = z.strictObject({ confirm: confirm.optional() })
export type RestrictionLiftInput = z.infer<typeof restrictionLiftSchema>

/** A suspension past its end is over, with no job needed to lift it. */
export function isRestrictionActive(
  r: { lifted_at: Date | string | null; ends_at: Date | string | null },
  now: Date = new Date(),
): boolean {
  return r.lifted_at === null && (r.ends_at === null || new Date(r.ends_at) > now)
}

export type AccountRestrictionDto = {
  id: number
  kind: RestrictionKind
  /** For staff only. */
  reason: string
  /** What the person reads; null on a payout hold. */
  publicMessage: string | null
  endsAt: string | null
  active: boolean
  createdByEmail: string
  createdAt: string
  liftedAt: string | null
  liftedByEmail: string | null
}

/** `code` on a 502 when Clerk can't be reached: nothing was changed, and a ban goes through with the user id as `confirm`. */
export const SIGN_IN_SERVICE_DOWN_CODE = "sign_in_service_down"

/** `signedOut` is false when the block is in place but their sessions couldn't be ended; null when there are none to end. */
export type RestrictionResultDto = { restriction: AccountRestrictionDto; signedOut: boolean | null }

export const ACCOUNT_NOTE_KINDS = ["note", "warning"] as const
export type AccountNoteKind = (typeof ACCOUNT_NOTE_KINDS)[number]

/** A note is for staff only. A warning is also sent to the person, as written. */
export const accountNoteCreateSchema = z.strictObject({
  kind: z.enum(ACCOUNT_NOTE_KINDS),
  body: z.string().trim().min(3, "Write a few words").max(2000),
})
export type AccountNoteCreateInput = z.infer<typeof accountNoteCreateSchema>
export type AccountNoteDto = { id: number; kind: AccountNoteKind; body: string; authorEmail: string; createdAt: string }

/** One line of a person's or organization's history, newest first. Staff only. */
export type AccountTimelineItemDto = {
  id: string
  kind: "joined" | "restricted" | "lifted" | "note" | "warning" | "activity"
  title: string
  detail: string | null
  actorEmail: string | null
  at: string
}

/** The same three blocks on a person's page and an organization's. */
export type AccountHistoryDto = {
  /** Newest first, lifted ones included. */
  restrictions: AccountRestrictionDto[]
  notes: AccountNoteDto[]
  timeline: AccountTimelineItemDto[]
}

/** GET /v1/users/[type]/[id] */
export type AccountPersonDto = AccountHistoryDto & {
  user: PlatformUserDto
  /** Advertisers only. `soleOwner`: banning them leaves nobody able to run it. */
  org: { id: number; name: string; roleName: string | null; isOwner: boolean; soleOwner: boolean } | null
  /** Drivers only. */
  driver: { profileId: number; status: string; city: string | null } | null
  /** The same email has an account on the other side too. Nothing here acts on it. */
  otherAccount: { type: PlatformUserType; id: string } | null
  /** A banned person had the same email or phone. Only a flag: it never blocks. */
  repeatSignup: { matched: "email" | "phone"; bannedAt: string; /** The banned account. An older API leaves it out. */ account?: { type: PlatformUserType; id: string } } | null
  /** Their email is an Admobi address. */
  isStaffEmail: boolean
}

export type SignOutResultDto = { signedOut: boolean }

/**
 * Someone removed from an organization who can be put back. Removing keeps their role but always ends ownership,
 * so nobody comes back as an owner. The role is null if they had none (an owner often doesn't) or it was deleted since.
 */
export type RemovedMemberDto = {
  id: number
  name: string | null
  email: string | null
  roleId: number | null
  roleName: string | null
  removedAt: string
}

export const memberRestoreSchema = z.strictObject({ roleId: z.number().int().positive() })
export type MemberRestoreInput = z.infer<typeof memberRestoreSchema>

export const opsOwnershipTransferSchema = z.strictObject({ memberId: z.number().int().positive(), reason, confirm })
export type OpsOwnershipTransferInput = z.infer<typeof opsOwnershipTransferSchema>

/* ---- What the restricted person sees ---- */

/** `code` on the 403 a restricted person gets, so apps can tell it from a missing permission. */
export const ACCOUNT_RESTRICTED_CODE = "account_restricted"

/** `scope` is "org" when the organization is suspended rather than the person. */
export type AccountRestrictionNotice = { scope: "person" | "org"; kind: "ban" | "suspend"; message: string; endsAt: string | null }

/** GET /v1/customer/account-status and /v1/driver/account-status: null when nothing is restricted. */
export type AccountStatusDto = { restriction: AccountRestrictionNotice | null }

export type AccountRestrictedError = { error: string; code: typeof ACCOUNT_RESTRICTED_CODE; restriction: AccountRestrictionNotice }
