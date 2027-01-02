import { Button, Icon, Screen, Text, type as typeScale, useUi } from "@workspace/mobile-ui"
import { groupFormFieldsBySection, splitCsv, type FormFieldDef } from "@workspace/ops-contracts"
import { useMemo, useState } from "react"
import { Pressable, View } from "react-native"

import { SectionLabel } from "@/components/app/section-label"
import { Field, Label, inputStyle } from "@/components/ui"
import { ApiErrorBanner } from "@/components/ui/api-error-banner"
import { BottomSheetPicker } from "@/components/ui/bottom-sheet-picker"
import { sentence } from "@/lib/sentence"

type EntityFormScreenProps = {
  fields: FormFieldDef[]
  initialValues?: Record<string, string>
  submitLabel?: string
  saving?: boolean
  error?: string | null
  fieldErrors?: Record<string, string>
  onDismissError?: () => void
  onSubmit: (values: Record<string, string>) => Promise<void>
}

export function EntityFormScreen({
  fields,
  initialValues = {},
  submitLabel = "Save",
  saving = false,
  error,
  fieldErrors = {},
  onDismissError,
  onSubmit,
}: EntityFormScreenProps) {
  const ui = useUi()
  const [values, setValues] = useState<Record<string, string>>(() => {
    const next: Record<string, string> = {}
    for (const field of fields) {
      next[field.name] = initialValues[field.name] ?? ""
    }
    return next
  })
  const [selectField, setSelectField] = useState<FormFieldDef | null>(null)
  const [submitAttempted, setSubmitAttempted] = useState(false)

  const sections = useMemo(() => groupFormFieldsBySection(fields), [fields])

  const missingFields = useMemo(() => {
    return fields.filter((field) => field.required && !values[field.name]?.trim())
  }, [fields, values])
  const missingFieldNames = useMemo(
    () => new Set(missingFields.map((field) => field.name)),
    [missingFields],
  )

  const handleSubmit = () => {
    if (saving) return
    if (missingFields.length > 0) {
      setSubmitAttempted(true)
      return
    }
    void onSubmit(values)
  }

  const renderField = (field: FormFieldDef) => {
    const value = values[field.name] ?? ""
    const problem = submitAttempted && missingFieldNames.has(field.name) ? `${field.label} is required.` : fieldErrors[field.name]
    const chosen = (field.multi ? splitCsv(value) : value ? [value] : []).map((v) => field.options?.find((option) => option.value === v)?.label ?? sentence(v))
    return (
      <View key={field.name}>
        <Label>{field.required ? field.label : `${field.label} (optional)`}</Label>
        {field.options?.length ? (
          <Pressable
            style={{ ...inputStyle(ui, { error: !!problem }), flexDirection: "row", alignItems: "center", gap: 8 }}
            onPress={() => setSelectField(field)}
            accessibilityRole="button"
            accessibilityLabel={`${field.label}: ${chosen.join(", ") || "not chosen"}`}
          >
            <Text style={{ fontSize: 16, flex: 1, color: chosen.length > 0 ? ui.text : ui.faint }}>{chosen.join(", ") || "Choose"}</Text>
            <Icon name="chevron-down" size={18} color={ui.muted} />
          </Pressable>
        ) : (
          <Field
            value={value}
            onChangeText={(text) => setValues((current) => ({ ...current, [field.name]: text }))}
            placeholder={field.placeholder}
            accessibilityLabel={field.label}
            error={!!problem}
            keyboardType={field.type === "email" ? "email-address" : /phone/i.test(field.name) ? "phone-pad" : "default"}
            autoCapitalize={field.type === "email" ? "none" : "sentences"}
            autoCorrect={field.type !== "email"}
            multiline={field.type === "multiline"}
          />
        )}
        {problem ? <Text style={{ ...typeScale.meta, color: ui.bad, marginTop: 4 }}>{problem}</Text> : null}
      </View>
    )
  }

  return (
    <>
      <Screen
        footer={
          <View style={{ flex: 1, gap: 8 }}>
            {/* Beside the button, because the field at fault can be scrolled out of sight. */}
            {submitAttempted && missingFields.length > 0 ? (
              <Text style={{ ...typeScale.meta, color: ui.bad }}>Still needed: {missingFields.map((field) => field.label).join(", ")}</Text>
            ) : null}
            <Button sends label={submitLabel} loading={saving} onPress={handleSubmit} />
          </View>
        }
      >
        {error ? <ApiErrorBanner message={error} onDismiss={onDismissError} /> : null}
        {sections.map((section, index) => (
          <View key={`${section.title ?? "fields"}-${index}`} style={{ gap: 14 }}>
            {section.title ? <SectionLabel title={section.title} /> : null}
            {section.fields.map(renderField)}
          </View>
        ))}
      </Screen>

      <BottomSheetPicker
        visible={selectField != null}
        onClose={() => setSelectField(null)}
        title={selectField?.label}
        options={selectField?.options ?? []}
        multi={selectField?.multi}
        value={
          selectField?.multi
            ? splitCsv(selectField ? values[selectField.name] ?? "" : "")
            : selectField
              ? values[selectField.name] ?? ""
              : ""
        }
        onSelect={(optionValue) => {
          if (!selectField) return
          if (selectField.multi) {
            const current = splitCsv(values[selectField.name] ?? "")
            const next = current.includes(optionValue)
              ? current.filter((v) => v !== optionValue)
              : [...current, optionValue]
            setValues((prev) => ({ ...prev, [selectField.name]: next.join(", ") }))
          } else {
            setValues((prev) => ({ ...prev, [selectField.name]: optionValue }))
            setSelectField(null)
          }
        }}
      />
    </>
  )
}
