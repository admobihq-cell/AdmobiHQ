import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { Button, Card, LoadError, Notice, Screen, Sheet, SkeletonFields, Text, type as typeScale, useUi } from "@workspace/mobile-ui"
import {
  changedFields,
  changedPaymentFields,
  COMPANY_FIELD_GROUPS,
  COMPANY_FIELD_LABEL,
  COMPANY_LONG_FIELDS,
  companySchema,
  createInFlightGuard,
  formatDateTime,
  payToLines,
  type CompanyDetails,
  type CompanyDto,
  type CompanyField,
  type CompanyFieldGroup,
} from "@workspace/ops-contracts"
import { useMemo, useState } from "react"
import { View, type TextInputProps } from "react-native"

import { PdfPreview } from "@/components/billing/document-preview"
import { Field, Label } from "@/components/ui"
import { formatSendError, formatOpsError } from "@/lib/format-error"
import { API_URL, useOpsAuthReady, useOpsClient } from "@/lib/ops-client"
import { usePageHeader } from "@/lib/page-header"
import { useLeaveGuard } from "@/lib/use-leave-guard"

const COMPANY_KEY = ["ops-company"]

const INPUT: Partial<Record<CompanyField, TextInputProps>> = {
  taxPin: { autoCapitalize: "characters", autoCorrect: false },
  email: { keyboardType: "email-address", autoCorrect: false },
  phone: { keyboardType: "phone-pad" },
  website: { keyboardType: "url", autoCorrect: false },
  accountNumber: { autoCapitalize: "characters", autoCorrect: false },
  paybill: { keyboardType: "number-pad" },
  paybillAccount: { autoCorrect: false },
}

/** What Admobi prints about itself on invoices and quotes. Admins only, which `AccessGate` checks first. */
export default function CompanyScreen() {
  usePageHeader("Company & billing")
  const ui = useUi()
  const client = useOpsClient()
  // Always read fresh and never saved on the phone: it says where customers' money goes.
  const company = useQuery({ queryKey: COMPANY_KEY, queryFn: () => client.company.get(), enabled: useOpsAuthReady(), staleTime: Infinity, gcTime: 0 })
  if (company.data) return <CompanyForm saved={company.data} />
  return (
    <Screen>
      <Text style={{ ...typeScale.body, color: ui.muted }}>What Admobi prints about itself.</Text>
      {company.error ? (
        <LoadError message={formatOpsError(company.error, API_URL)} onRetry={() => void company.refetch()} />
      ) : (
        <Card>
          <SkeletonFields count={5} />
        </Card>
      )}
    </Screen>
  )
}

function CompanyForm({ saved }: { saved: CompanyDto }) {
  const ui = useUi()
  const client = useOpsClient()
  const queryClient = useQueryClient()
  const guard = useMemo(() => createInFlightGuard(), [])
  const [draft, setDraft] = useState<CompanyDetails>(saved.details)
  const [confirming, setConfirming] = useState<CompanyFieldGroup | null>(null)
  const [previewing, setPreviewing] = useState(false)

  const checked = companySchema.safeParse(draft)
  const errors = new Map(checked.success ? [] : checked.error.issues.map((issue) => [issue.path[0] as CompanyField, issue.message]))
  const only = (group: CompanyFieldGroup) => Object.fromEntries(group.fields.map((field) => [field, draft[field]])) as Partial<CompanyDetails>
  const changed = new Set(changedFields(saved.details, draft))
  useLeaveGuard(changed.size > 0)

  const save = useMutation({
    mutationFn: ({ group, confirmPayment }: { group: CompanyFieldGroup; confirmPayment: boolean }) => client.company.update({ details: only(group), confirmPayment }),
    onSuccess: (dto, { group }) => {
      queryClient.setQueryData(COMPANY_KEY, dto)
      // Only this card's fields: another may have unsaved typing.
      setDraft((now) => ({ ...now, ...Object.fromEntries(group.fields.map((field) => [field, dto.details[field]])) }))
    },
    // A lost answer may still have saved, so read what the server has. What was typed stays.
    onError: () => void queryClient.invalidateQueries({ queryKey: COMPANY_KEY }),
    onSettled: () => guard.finish(),
  })
  const send = (group: CompanyFieldGroup, confirmPayment: boolean) => {
    setConfirming(null)
    if (guard.tryStart()) save.mutate({ group, confirmPayment })
  }
  const submit = (group: CompanyFieldGroup) => {
    if (changedPaymentFields(saved.details, { ...saved.details, ...only(group) }).length > 0) setConfirming(group)
    else send(group, false)
  }

  const missing = [...(saved.details.taxPin ? [] : ["the KRA PIN"]), ...(payToLines(saved.details).length > 0 ? [] : ["a bank account or paybill"])]

  return (
    <>
      <Screen>
        <Text style={{ ...typeScale.body, color: ui.muted }}>What Admobi prints about itself. Invoices and quotes you have already sent never change.</Text>
        {missing.length > 0 ? <Notice tone="review" title={`Missing: ${missing.join(" and ")}`} detail="New invoices and quotes go out without it until you add it here." /> : null}
        {COMPANY_FIELD_GROUPS.map((group) => {
          const invalid = group.fields.some((field) => errors.has(field))
          const dirty = group.fields.some((field) => changed.has(field))
          const mine = save.variables?.group === group
          return (
            <Card key={group.title}>
              <View style={{ gap: 2 }}>
                <Text style={typeScale.card} accessibilityRole="header">
                  {group.title}
                </Text>
                <Text style={{ ...typeScale.meta, color: ui.muted }}>{group.about}</Text>
              </View>
              {group.fields.map((field) => {
                const long = COMPANY_LONG_FIELDS.has(field)
                const error = changed.has(field) ? errors.get(field) : undefined
                return (
                  <View key={field}>
                    <Label>{COMPANY_FIELD_LABEL[field]}</Label>
                    <Field
                      value={draft[field]}
                      onChangeText={(value) => setDraft((now) => ({ ...now, [field]: value }))}
                      error={Boolean(error)}
                      editable={!(save.isPending && mine)}
                      multiline={long}
                      autoCapitalize={long ? "sentences" : ["email", "website", "paybillAccount"].includes(field) ? "none" : "words"}
                      accessibilityLabel={COMPANY_FIELD_LABEL[field]}
                      {...INPUT[field]}
                    />
                    {error ? (
                      <Text accessibilityLiveRegion="polite" style={{ ...typeScale.meta, color: ui.bad, marginTop: 4 }}>
                        {error}
                      </Text>
                    ) : null}
                  </View>
                )
              })}
              <View accessibilityLiveRegion="polite">
                {mine && save.error && dirty ? <Notice title="That wasn't saved" detail={formatSendError(save.error, API_URL)} /> : null}
                {mine && save.isSuccess && !dirty ? <Notice tone="good" icon="check" title="Saved" /> : null}
              </View>
              <Button
                sends
                label="Save"
                accessibilityLabel={`Save ${group.title.toLowerCase()}`}
                loading={save.isPending && mine}
                disabled={!dirty || invalid || save.isPending}
                onPress={() => submit(group)}
              />
            </Card>
          )
        })}
        <Button kind="secondary" icon="eye" label="See a sample invoice" disabled={!checked.success} onPress={() => setPreviewing(true)} />
        <Text style={{ ...typeScale.meta, color: ui.muted }}>
          {checked.success ? "It uses what is typed above, saved or not." : "Fix the details marked in red to see a sample."}
          {saved.updated_by_email && saved.updated_at ? ` Last changed by ${saved.updated_by_email}, ${formatDateTime(saved.updated_at)}.` : ""}
        </Text>
      </Screen>

      <Sheet
        visible={confirming !== null}
        onClose={() => setConfirming(null)}
        title="Change where customers pay?"
        footer={
          <>
            <Button sends label="Change payment details" onPress={() => confirming && send(confirming, true)} />
            <Button kind="text" label="Go back" onPress={() => setConfirming(null)} />
          </>
        }
      >
        <Text style={{ ...typeScale.body, color: ui.muted }}>Check every digit. New invoices will send money here, and every admin gets an email about it.</Text>
        {changedPaymentFields(saved.details, draft).map((field) => (
          <View key={field} accessible accessibilityLabel={`${COMPANY_FIELD_LABEL[field]}: ${saved.details[field] || "empty"} changes to ${draft[field] || "empty"}`}>
            <Text style={{ ...typeScale.meta, color: ui.muted }}>{COMPANY_FIELD_LABEL[field]}</Text>
            <Text style={{ ...typeScale.body, color: ui.muted, textDecorationLine: "line-through" }}>{saved.details[field] || "Empty"}</Text>
            <Text style={typeScale.amount}>{draft[field] || "Empty"}</Text>
          </View>
        ))}
      </Sheet>
      {previewing ? <PdfPreview title="Sample invoice" queryKey={["company-sample", draft]} load={() => client.company.sample(draft)} onClose={() => setPreviewing(false)} /> : null}
    </>
  )
}
