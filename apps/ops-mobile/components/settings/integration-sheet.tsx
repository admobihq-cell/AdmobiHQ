import { useEffect, useMemo, useState } from "react"
import { View } from "react-native"
import { Button, Notice, Sheet } from "@workspace/mobile-ui"
import { useMutation, useQueryClient } from "@tanstack/react-query"
import type { IntegrationDto } from "@workspace/ops-contracts"
import {
  BILLING_CYCLES,
  CATEGORIES,
  CURRENCIES,
  STATUSES,
  STATUS_LABEL,
  integrationInputSchema,
} from "@workspace/ops-contracts/integration-costs"
import { createInFlightGuard } from "@workspace/ops-contracts"

import { PickerField } from "@/components/finances/picker-field"
import { Field, Label } from "@/components/ui"
import { ConfirmDialog } from "@/components/ui/confirm-dialog"
import { formatOpsError } from "@/lib/format-error"
import { API_URL, useOpsClient } from "@/lib/ops-client"

export const integrationsKey = ["ops-integrations"] as const

export const CYCLE_LABEL: Record<string, string> = { monthly: "Monthly", annual: "Annual", usage: "Usage-based", free: "Free" }

type Form = {
  name: string
  category: string
  purpose: string
  url: string
  plan: string
  cost: string
  currency: string
  billing_cycle: string
  status: string
  owner: string
  notes: string
}

const EMPTY: Form = {
  name: "",
  category: "infrastructure",
  purpose: "",
  url: "",
  plan: "",
  cost: "0",
  currency: "USD",
  billing_cycle: "monthly",
  status: "active",
  owner: "",
  notes: "",
}

const fromDto = (i: IntegrationDto): Form => ({ ...i, cost: String(i.cost) })

/**
 * Add, edit or delete one integration. Validates with the schema the API and ops web use
 * (`integrationInputSchema`); the API still decides. `integration` null means add.
 */
export function IntegrationSheet({
  visible,
  integration,
  onClose,
}: {
  visible: boolean
  integration: IntegrationDto | null
  onClose: () => void
}) {
  const client = useOpsClient()
  const queryClient = useQueryClient()
  const guard = useMemo(() => createInFlightGuard(), [])
  const [form, setForm] = useState<Form>(EMPTY)
  const [error, setError] = useState<string | null>(null)
  const [confirmDelete, setConfirmDelete] = useState(false)

  useEffect(() => {
    if (visible) {
      setForm(integration ? fromDto(integration) : EMPTY)
      setError(null)
    }
  }, [visible, integration])

  const set = <K extends keyof Form>(key: K) => (value: Form[K]) => setForm((f) => ({ ...f, [key]: value }))
  const done = async () => {
    await queryClient.invalidateQueries({ queryKey: integrationsKey })
    setConfirmDelete(false)
    onClose()
  }

  const save = useMutation({
    mutationFn: (body: ReturnType<typeof integrationInputSchema.parse>) =>
      integration ? client.integrations.update(integration.id, body) : client.integrations.create(body),
    onSuccess: done,
    onError: (e) => setError(formatOpsError(e, API_URL)),
    onSettled: () => guard.finish(),
  })
  const remove = useMutation({
    mutationFn: () => client.integrations.remove(integration!.id),
    onSuccess: done,
    onError: (e) => {
      setConfirmDelete(false)
      setError(formatOpsError(e, API_URL))
    },
    onSettled: () => guard.finish(),
  })

  function submit() {
    if (!guard.tryStart()) return
    const parsed = integrationInputSchema.safeParse(form)
    if (!parsed.success) {
      guard.finish()
      return setError(parsed.error.issues[0]?.message ?? "Check the form and try again.")
    }
    setError(null)
    save.mutate(parsed.data)
  }

  const busy = save.isPending || remove.isPending
  return (
    <>
      <Sheet
        // Two sheets at once don't show on iOS, so this one steps aside for the question.
        visible={visible && !confirmDelete}
        onClose={() => {
          if (!busy) onClose()
        }}
        title={integration ? "Edit integration" : "Add an integration"}
        footer={
          <>
            {error ? <Notice title={error} /> : null}
            <Button sends label={integration ? "Save changes" : "Add integration"} loading={save.isPending} disabled={remove.isPending} onPress={submit} />
            {integration ? <Button kind="dangerSoft" label="Delete" disabled={busy} onPress={() => setConfirmDelete(true)} /> : null}
          </>
        }
      >
        <View>
          <Label>Name</Label>
          <Field value={form.name} onChangeText={set("name")} placeholder="e.g. Resend" editable={!busy} maxLength={120} accessibilityLabel="Name" />
        </View>
        <PickerField
          label="Category"
          placeholder="Choose a category"
          options={CATEGORIES.map((c) => ({ value: c.value, label: c.label }))}
          value={form.category}
          onSelect={set("category")}
          disabled={busy}
        />
        <View>
          <Label>Cost</Label>
          <Field value={form.cost} onChangeText={set("cost")} keyboardType="decimal-pad" editable={!busy} accessibilityLabel="Cost" />
        </View>
        <PickerField
          label="Currency"
          placeholder="Currency"
          options={CURRENCIES.map((c) => ({ value: c, label: c }))}
          value={form.currency}
          onSelect={set("currency")}
          disabled={busy}
        />
        <PickerField
          label="Billing"
          placeholder="Billing cycle"
          options={BILLING_CYCLES.map((c) => ({ value: c, label: CYCLE_LABEL[c] ?? c }))}
          value={form.billing_cycle}
          onSelect={set("billing_cycle")}
          disabled={busy}
        />
        <PickerField
          label="Status"
          placeholder="Status"
          options={STATUSES.map((s) => ({ value: s, label: STATUS_LABEL[s] ?? s }))}
          value={form.status}
          onSelect={set("status")}
          disabled={busy}
        />
        <View>
          <Label>Plan (optional)</Label>
          <Field value={form.plan} onChangeText={set("plan")} editable={!busy} maxLength={120} accessibilityLabel="Plan" />
        </View>
        <View>
          <Label>What it is for (optional)</Label>
          <Field value={form.purpose} onChangeText={set("purpose")} editable={!busy} maxLength={300} accessibilityLabel="What it is for" />
        </View>
        <View>
          <Label>Website (optional)</Label>
          <Field value={form.url} onChangeText={set("url")} autoCapitalize="none" keyboardType="url" editable={!busy} accessibilityLabel="Website" />
        </View>
        <View>
          <Label>Owner (optional)</Label>
          <Field value={form.owner} onChangeText={set("owner")} editable={!busy} maxLength={120} accessibilityLabel="Owner" />
        </View>
        <View>
          <Label>Notes (optional)</Label>
          <Field value={form.notes} onChangeText={set("notes")} multiline editable={!busy} maxLength={500} accessibilityLabel="Notes" />
        </View>
      </Sheet>

      <ConfirmDialog
        sends
        visible={confirmDelete}
        title={`Delete ${integration?.name ?? "this integration"}?`}
        message="It is removed from the ledger and from the monthly totals."
        confirmLabel={remove.isPending ? "Deleting…" : "Delete"}
        destructive
        onConfirm={() => {
          if (guard.tryStart()) remove.mutate()
        }}
        onCancel={() => setConfirmDelete(false)}
      />
    </>
  )
}
