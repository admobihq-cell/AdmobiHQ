import type { AnnouncementTemplate } from "@prisma/client"
import type { AnnouncementTemplateDto, OutreachChannel, OutreachIntent } from "@workspace/ops-contracts"

export function toTemplateDto(row: AnnouncementTemplate): AnnouncementTemplateDto {
  return {
    id: row.id,
    key: row.key,
    name: row.name,
    intent: row.intent as OutreachIntent,
    title: row.title,
    body: row.body,
    email_subject: row.email_subject,
    email_body: row.email_body,
    default_channels: row.default_channels as OutreachChannel[],
    archived_at: row.archived_at?.toISOString() ?? null,
    created_by_email: row.created_by_email,
    updated_by_email: row.updated_by_email,
    created_at: row.created_at.toISOString(),
    updated_at: row.updated_at.toISOString(),
  }
}
