import { useCallback } from "react"
import { useRouter } from "expo-router"
import { Button } from "@workspace/mobile-ui"
import { LEAD_STATUS_OPTIONS } from "@workspace/ops-contracts"

import { leadStatusVariant } from "@/components/app/entity-list-rows"
import { detailValue, EntityDetail } from "@/components/entity/EntityDetail"
import { useCan, useOpsClient } from "@/lib/ops-client"
import { budgetLabel } from "@/lib/sentence"

export default function LeadDetailScreen() {
  const client = useOpsClient()
  const router = useRouter()
  const canBook = useCan()(["campaigns"])
  const load = useCallback((id: number) => client.leads.get(id), [client])
  const remove = useCallback((id: number) => client.leads.delete(id), [client])

  return (
    <EntityDetail
      entity="leads"
      load={load}
      remove={remove}
      editHref={(recordId) => `/(ops)/leads/edit/${recordId}`}
      actions={(item) =>
        canBook ? <Button size="medium" kind="secondary" icon="calendar" label="Book campaign" onPress={() => router.push(`/(ops)/campaigns/book?lead=${item.id}` as never)} /> : null
      }
      statusOptions={LEAD_STATUS_OPTIONS}
      getStatus={(item) => item.status}
      getStatusVariant={leadStatusVariant}
      onStatusChange={(recordId, status) =>
        client.leads.update(recordId, { status: status as never })
      }
      title={(item) => item.company_name}
      chips={(item) => [
        ...(item.budget_range
          ? [
              {
                label: budgetLabel(item.budget_range),
                variant: "muted" as const,
              },
            ]
          : []),
      ]}
      sections={(item) => [
        {
          title: "Contact",
          fields: [
            { label: "Contact name", value: item.contact_name },
            { label: "Email", value: item.email, copyable: true },
            {
              label: "Phone",
              value: item.phone,
              copyable: true,
              callable: true,
            },
          ],
        },
        {
          title: "Campaign",
          fields: [
            { label: "Audience", value: item.audience },
            { label: "Cities", value: detailValue(item.cities) },
            { label: "Formats", value: detailValue(item.ad_formats) },
            { label: "Duration", value: detailValue(item.duration) },
            {
              label: "Start date",
              value: detailValue(item.campaign_start_date),
            },
            { label: "Objective", value: detailValue(item.objective) },
            { label: "Industry", value: detailValue(item.industry) },
            { label: "Creative status", value: detailValue(item.creative_status) },
            { label: "Target audience", value: item.target_audience },
            { label: "Notes", value: item.additional_info },
          ],
        },
        {
          title: "Metadata",
          fields: [
            { label: "Created", value: detailValue(item.created_at) },
            { label: "Updated", value: detailValue(item.updated_at) },
          ],
        },
      ]}
    />
  )
}
