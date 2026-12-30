import { Chip, Text, type as typeScale, useUi } from "@workspace/mobile-ui"
import {
  CAMPAIGN_FORMATS,
  CAMPAIGN_MARKETS,
  CAMPAIGN_OBJECTIVES,
  CAMPAIGN_OBJECTIVE_LABELS,
  DAYPARTS,
  DAYPART_LABELS,
  bikeSidesOptions,
  nairobiDay,
  slotLengthOptions,
  type BookingBriefForm,
  type BookingContactForm,
} from "@workspace/ops-contracts"
import { FORMAT_LABELS } from "@workspace/ops-contracts/campaign-flight"
import { View, type TextInputProps } from "react-native"

import { PickerField } from "@/components/finances/picker-field"
import { Field, Label } from "@/components/ui"
import { DateField } from "@/components/ui/date-field"

type Option = { value: string; label: string }

export function TypedField({ label, hint, ...props }: TextInputProps & { label: string; hint?: string }) {
  const ui = useUi()
  return (
    <View>
      <Label>{label}</Label>
      <Field accessibilityLabel={label} autoCapitalize="sentences" {...props} />
      {hint ? <Text style={{ ...typeScale.meta, color: ui.muted, marginTop: 4 }}>{hint}</Text> : null}
    </View>
  )
}

function Checks({ label, options, value, onChange, disabled }: { label: string; options: Option[]; value: string[]; onChange: (next: string[]) => void; disabled: boolean }) {
  return (
    <View>
      <Label>{label}</Label>
      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
        {options.map((o) => (
          <Chip
            key={o.value}
            check
            label={o.label}
            disabled={disabled}
            selected={value.includes(o.value)}
            // Kept in the listed order whichever way they are ticked.
            onPress={() => onChange(options.map((x) => x.value).filter((v) => (v === o.value ? !value.includes(v) : value.includes(v))))}
          />
        ))}
      </View>
    </View>
  )
}

export function ContactFields({ value, onChange, disabled }: { value: BookingContactForm; onChange: (next: BookingContactForm) => void; disabled: boolean }) {
  const typed = (key: keyof BookingContactForm) => ({ value: value[key], editable: !disabled, onChangeText: (text: string) => onChange({ ...value, [key]: text }) })
  return (
    <>
      <TypedField label="Contact name" autoCapitalize="words" maxLength={120} {...typed("contactName")} />
      <TypedField label="Phone" keyboardType="phone-pad" maxLength={40} {...typed("phone")} />
      <TypedField label="Email" hint="Where the payment link goes. Read it back to them." keyboardType="email-address" autoCapitalize="none" autoCorrect={false} {...typed("email")} />
    </>
  )
}

export function BriefFields({ value: f, onChange, disabled, budgetLocked = false }: { value: BookingBriefForm; onChange: (next: BookingBriefForm) => void; disabled: boolean; budgetLocked?: boolean }) {
  const set = <K extends keyof BookingBriefForm>(key: K) => (next: BookingBriefForm[K]) => onChange({ ...f, [key]: next })
  const today = nairobiDay(new Date())
  return (
    <>
      <TypedField label="Campaign name" maxLength={120} value={f.name} onChangeText={set("name")} editable={!disabled} />
      <Checks label="Areas" options={CAMPAIGN_MARKETS.map((m) => ({ value: m, label: m }))} value={f.markets} onChange={set("markets")} disabled={disabled} />
      <View style={{ flexDirection: "row", gap: 10 }}>
        <View style={{ flex: 1 }}>
          <DateField label="Starts" value={f.startsOn} min={today} onChange={(startsOn) => onChange({ ...f, startsOn, endsOn: f.endsOn && f.endsOn < startsOn ? startsOn : f.endsOn })} disabled={disabled} />
        </View>
        <View style={{ flex: 1 }}>
          <DateField label="Ends" value={f.endsOn} min={f.startsOn || today} onChange={set("endsOn")} disabled={disabled} />
        </View>
      </View>
      <PickerField label="Runs on" placeholder="Choose" options={CAMPAIGN_FORMATS.map((x) => ({ value: x, label: FORMAT_LABELS[x] ?? x }))} value={f.format} onSelect={set("format")} disabled={disabled} />
      <TypedField
        label="Budget in KES"
        hint={budgetLocked ? "Already paid for, so it can't change." : undefined}
        keyboardType="number-pad"
        value={f.budget}
        onChangeText={set("budget")}
        editable={!disabled && !budgetLocked}
      />
      {f.format !== "delivery_bike" ? (
        <>
          <PickerField label="Ad length" placeholder="Choose" options={slotLengthOptions.map((o) => ({ value: String(o.seconds), label: o.label }))} value={f.slotSeconds} onSelect={set("slotSeconds")} disabled={disabled} />
          <Checks label="Times of day" options={DAYPARTS.map((d) => ({ value: d, label: DAYPART_LABELS[d] }))} value={f.dayparts} onChange={set("dayparts")} disabled={disabled} />
        </>
      ) : null}
      {f.format !== "taxi_top" ? (
        <>
          <TypedField label="Bikes" keyboardType="number-pad" value={f.bikes} onChangeText={set("bikes")} editable={!disabled} />
          <PickerField label="Sides per bike" placeholder="Choose" options={bikeSidesOptions.map((o) => ({ value: String(o.sides), label: o.label }))} value={f.bikeSides} onSelect={set("bikeSides")} disabled={disabled} />
        </>
      ) : null}
      <PickerField label="Goal" placeholder="Choose" options={CAMPAIGN_OBJECTIVES.map((o) => ({ value: o, label: CAMPAIGN_OBJECTIVE_LABELS[o] }))} value={f.objective} onSelect={set("objective")} disabled={disabled} />
      <TypedField label="Notes (optional)" multiline maxLength={2000} value={f.notes} onChangeText={set("notes")} editable={!disabled} />
    </>
  )
}
