import { z } from "zod"

import { ANNOUNCEMENT_CATEGORIES } from "./enums"
import type { AccountBlocker } from "./health"

/**
 * Outreach to advertiser organizations, sent through Announcements. The app-wide
 * `broadcastCreateSchema` is deliberately untouched: ops-mobile and the OTA release
 * notice post that body, so org sends have their own schema and route.
 */

export const OUTREACH_CHANNELS = ["in_app", "push", "email"] as const
export type OutreachChannel = (typeof OUTREACH_CHANNELS)[number]

export const OUTREACH_MEMBER_SCOPES = ["owners_admins", "everyone"] as const
export type OutreachMemberScope = (typeof OUTREACH_MEMBER_SCOPES)[number]

export const OUTREACH_INTENTS = ["dormant", "short_of_funds", "rejected_repeatedly", "spend_down", "general"] as const
export type OutreachIntent = (typeof OUTREACH_INTENTS)[number]

export const MAX_OUTREACH_ORGS = 500

/** Push limits, shared with the app-wide broadcast. */
export const OUTREACH_TITLE_MAX = 65
export const OUTREACH_BODY_MAX = 178

const KNOWN_PLACEHOLDERS = new Set(["first_name", "org_name"])

/**
 * Tokens that look like placeholders but that `renderAnnouncementTemplate` would not fill:
 * `{{name}}` (unknown) and `{first_name}` (single braces). Either would reach a client raw.
 */
export function findUnknownPlaceholders(text: string): string[] {
  const found: { at: number; token: string }[] = []
  for (const m of text.matchAll(/\{\{([^{}]*)\}\}/g)) {
    if (!KNOWN_PLACEHOLDERS.has(m[1]!.trim())) found.push({ at: m.index!, token: m[0] })
  }
  // Single-brace tokens, ignoring the braces that belong to a {{ }} pair.
  for (const m of text.matchAll(/(?<!\{)\{([A-Za-z_][A-Za-z0-9_]*)\}(?!\})/g)) {
    found.push({ at: m.index!, token: m[0] })
  }
  return found.sort((a, b) => a.at - b.at).map((f) => f.token)
}

function noUnknownPlaceholders(label: string) {
  return (text: string, ctx: z.RefinementCtx) => {
    const bad = findUnknownPlaceholders(text)
    if (bad.length > 0) {
      ctx.addIssue({
        code: "custom",
        message: `${label} has a placeholder that isn't filled in: ${bad.join(", ")}. Use {{first_name}} or {{org_name}}.`,
      })
    }
  }
}

const title = z.string().trim().min(1).max(OUTREACH_TITLE_MAX).superRefine(noUnknownPlaceholders("The title"))
const body = z.string().trim().min(1).max(OUTREACH_BODY_MAX).superRefine(noUnknownPlaceholders("The message"))
const emailSubject = z.string().trim().min(1).max(150).superRefine(noUnknownPlaceholders("The email subject"))
const emailBody = z.string().trim().min(1).max(5000).superRefine(noUnknownPlaceholders("The email body"))
const channels = z.array(z.enum(OUTREACH_CHANNELS)).min(1, "Pick at least one channel.")

const orgIds = z.array(z.number().int().positive()).min(1, "Pick at least one organization.").max(MAX_OUTREACH_ORGS)
const memberScope = z.enum(OUTREACH_MEMBER_SCOPES)

/** What the composer asks for before sending: who would this reach? Sends nothing. */
export const orgBroadcastPreviewSchema = z.object({ org_ids: orgIds, member_scope: memberScope })
export type OrgBroadcastPreviewInput = z.infer<typeof orgBroadcastPreviewSchema>

export const orgBroadcastCreateSchema = z
  .object({
    org_ids: orgIds,
    member_scope: memberScope,
    channels,
    title,
    body,
    category: z.enum(ANNOUNCEMENT_CATEGORIES).default("announcement"),
    template_id: z.number().int().positive().nullable().optional(),
    email_subject: emailSubject.optional(),
    email_body: emailBody.optional(),
  })
  .superRefine((value, ctx) => {
    if (value.channels.includes("email") && (!value.email_subject || !value.email_body)) {
      ctx.addIssue({ code: "custom", path: ["email_subject"], message: "Add an email subject and body, or untick Email." })
    }
  })

export const announcementTemplateCreateSchema = z.object({
  key: z.string().trim().min(1).max(60).regex(/^[a-z0-9_]+$/, "Use lowercase letters, numbers and underscores."),
  name: z.string().trim().min(1).max(80),
  intent: z.enum(OUTREACH_INTENTS),
  title,
  body,
  email_subject: emailSubject,
  email_body: emailBody,
  default_channels: z.array(z.enum(OUTREACH_CHANNELS)).default(["in_app", "push", "email"]),
})

export const announcementTemplateUpdateSchema = announcementTemplateCreateSchema.omit({ key: true }).partial()

export type OrgBroadcastCreateInput = z.infer<typeof orgBroadcastCreateSchema>
export type AnnouncementTemplateCreateInput = z.infer<typeof announcementTemplateCreateSchema>
export type AnnouncementTemplateUpdateInput = z.infer<typeof announcementTemplateUpdateSchema>

export type AnnouncementTemplateDto = {
  id: number
  key: string
  name: string
  intent: OutreachIntent
  title: string
  body: string
  email_subject: string
  email_body: string
  default_channels: OutreachChannel[]
  archived_at: string | null
  created_by_email: string
  updated_by_email: string
  created_at: string
  updated_at: string
}

export type OrgBroadcastPreview = { people: number; organizations: number }

/** The template intent for a set of at-risk blockers: the shared one, else general. */
export function intentForBlockers(blockers: AccountBlocker[]): OutreachIntent {
  const first = blockers[0]
  return first !== undefined && blockers.every((b) => b === first) ? first : "general"
}

export function outreachHref(orgIds: number[], intent: OutreachIntent): string {
  return `/announcements?orgs=${orgIds.join(",")}&intent=${intent}`
}

export function parseOutreachParams(params: { orgs?: string; intent?: string }): {
  orgIds: number[]
  intent: OutreachIntent | null
} {
  const orgIds = (params.orgs ?? "")
    .split(",")
    .map((part) => part.trim())
    .filter((part) => /^\d+$/.test(part))
    .map(Number)
    .filter((id) => id > 0)
  const intent = (OUTREACH_INTENTS as readonly string[]).includes(params.intent ?? "")
    ? (params.intent as OutreachIntent)
    : null
  return { orgIds, intent }
}
