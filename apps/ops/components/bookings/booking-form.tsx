"use client"

import { useState, type ReactNode } from "react"

import {
  CAMPAIGN_FORMATS,
  CAMPAIGN_MARKETS,
  CAMPAIGN_OBJECTIVES,
  CAMPAIGN_OBJECTIVE_LABELS,
  DAYPARTS,
  DAYPART_LABELS,
  bikeSidesOptions,
  slotLengthOptions,
  splitCampaignList,
  type BookingCreateInput,
  type CampaignDto,
} from "@workspace/ops-contracts"
import { FORMAT_LABELS } from "@workspace/ops-contracts/campaign-flight"
import { Button } from "@workspace/ui/components/button"
import { Checkbox } from "@workspace/ui/components/checkbox"
import { Input } from "@workspace/ui/components/input"
import { Label } from "@workspace/ui/components/label"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@workspace/ui/components/select"
import { Textarea } from "@workspace/ui/components/textarea"

export type Brief = BookingCreateInput["brief"]
export type Contact = { contactName: string; email: string | null; phone: string | null }

type BriefForm = {
  name: string
  objective: string
  markets: string[]
  format: string
  budget: string
  startsOn: string
  endsOn: string
  slotSeconds: string
  dayparts: string[]
  bikes: string
  bikeSides: string
  notes: string
}

export const emptyBrief: BriefForm = {
  name: "", objective: "awareness", markets: [], format: "taxi_top", budget: "", startsOn: "", endsOn: "",
  slotSeconds: "15", dayparts: [...DAYPARTS], bikes: "1", bikeSides: "1", notes: "",
}

export function briefFrom(c: CampaignDto): BriefForm {
  return {
    name: c.name,
    objective: splitCampaignList(c.objective)[0] ?? "awareness",
    markets: splitCampaignList(c.market),
    format: c.format,
    budget: c.budget_kes ? String(Number(c.budget_kes)) : "",
    startsOn: c.starts_on ?? "",
    endsOn: c.ends_on ?? "",
    slotSeconds: String(c.slot_seconds ?? 15),
    dayparts: c.dayparts ? splitCampaignList(c.dayparts) : [...DAYPARTS],
    bikes: String(c.bikes ?? 1),
    bikeSides: String(c.bike_sides ?? 1),
    notes: c.notes ?? "",
  }
}

/** What the API takes, or the first thing still missing. */
export function readBrief(f: BriefForm): { brief: Brief } | { error: string } {
  const budget = Number(f.budget.replace(/[, ]/g, ""))
  if (!f.name.trim()) return { error: "Give the campaign a name" }
  if (!f.markets.length) return { error: "Pick at least one area" }
  if (!f.startsOn || !f.endsOn) return { error: "Pick the start and end dates" }
  if (f.endsOn < f.startsOn) return { error: "The end date is before the start date" }
  if (!(budget > 0)) return { error: "Enter the budget in KES" }
  const taxi = f.format !== "delivery_bike"
  const bikes = f.format !== "taxi_top"
  if (taxi && !f.dayparts.length) return { error: "Pick at least one time of day" }
  if (bikes && !(Number(f.bikes) >= 1)) return { error: "Enter how many bikes" }
  return {
    brief: {
      name: f.name.trim(),
      objective: f.objective,
      market: f.markets.join(", "),
      format: f.format as Brief["format"],
      budget_kes: budget,
      starts_on: f.startsOn,
      ends_on: f.endsOn,
      ...(taxi ? { slot_seconds: Number(f.slotSeconds), dayparts: f.dayparts.join(", ") } : {}),
      ...(bikes ? { bikes: Math.round(Number(f.bikes)), bike_sides: Number(f.bikeSides) } : {}),
      notes: f.notes.trim(),
    },
  }
}

export function Field({ id, label, hint, children }: { id: string; label: string; hint?: string; children: ReactNode }) {
  return (
    <div className="grid content-start gap-1.5">
      <Label htmlFor={id}>{label}</Label>
      {children}
      {hint ? <p className="text-xs text-muted-foreground">{hint}</p> : null}
    </div>
  )
}

export function Choice({ id, value, onChange, options }: { id: string; value: string; onChange: (v: string) => void; options: { value: string; label: string }[] }) {
  return (
    <Select value={value} onValueChange={onChange}>
      <SelectTrigger id={id} className="w-full"><SelectValue /></SelectTrigger>
      <SelectContent>
        {options.map((o) => <SelectItem key={o.value} value={o.value}>{o.label}</SelectItem>)}
      </SelectContent>
    </Select>
  )
}

function Checks({ legend, options, value, onChange }: { legend: string; options: { value: string; label: string }[]; value: string[]; onChange: (v: string[]) => void }) {
  return (
    <fieldset className="grid gap-2 sm:col-span-2">
      <legend className="mb-2 text-sm font-medium">{legend}</legend>
      <div className="flex flex-wrap gap-x-5 gap-y-2.5">
        {options.map((o) => (
          <label key={o.value} className="flex items-center gap-2 text-sm">
            <Checkbox
              checked={value.includes(o.value)}
              // Kept in the listed order whichever way they are ticked.
              onCheckedChange={(on) => onChange(options.map((x) => x.value).filter((v) => (v === o.value ? on === true : value.includes(v))))}
            />
            {o.label}
          </label>
        ))}
      </div>
    </fieldset>
  )
}

export function BriefFields({ value: f, onChange, budgetLocked }: { value: BriefForm; onChange: (next: BriefForm) => void; budgetLocked?: boolean }) {
  const set = <K extends keyof BriefForm>(key: K) => (v: BriefForm[K]) => onChange({ ...f, [key]: v })
  const typed = (key: "name" | "budget" | "startsOn" | "endsOn" | "bikes" | "notes") => ({
    id: `bk-${key}`,
    value: f[key],
    onChange: (e: { target: { value: string } }) => set(key)(e.target.value),
  })
  return (
    <div className="grid gap-4 sm:grid-cols-2">
      <Field id="bk-name" label="Campaign name"><Input {...typed("name")} maxLength={120} /></Field>
      <Field id="bk-objective" label="Goal">
        <Choice id="bk-objective" value={f.objective} onChange={set("objective")} options={CAMPAIGN_OBJECTIVES.map((o) => ({ value: o, label: CAMPAIGN_OBJECTIVE_LABELS[o] }))} />
      </Field>
      <Checks legend="Areas" options={CAMPAIGN_MARKETS.map((m) => ({ value: m, label: m }))} value={f.markets} onChange={set("markets")} />
      <Field id="bk-startsOn" label="Starts"><Input type="date" {...typed("startsOn")} /></Field>
      <Field id="bk-endsOn" label="Ends"><Input type="date" min={f.startsOn || undefined} {...typed("endsOn")} /></Field>
      <Field id="bk-format" label="Runs on">
        <Choice id="bk-format" value={f.format} onChange={set("format")} options={CAMPAIGN_FORMATS.map((x) => ({ value: x, label: FORMAT_LABELS[x] ?? x }))} />
      </Field>
      <Field id="bk-budget" label="Budget (KES)" hint={budgetLocked ? "Already paid for, so it can't change." : undefined}>
        <Input inputMode="numeric" disabled={budgetLocked} {...typed("budget")} />
      </Field>
      {f.format !== "delivery_bike" ? (
        <>
          <Field id="bk-slot" label="Ad length">
            <Choice id="bk-slot" value={f.slotSeconds} onChange={set("slotSeconds")} options={slotLengthOptions.map((o) => ({ value: String(o.seconds), label: o.label }))} />
          </Field>
          <Checks legend="Times of day" options={DAYPARTS.map((d) => ({ value: d, label: DAYPART_LABELS[d] }))} value={f.dayparts} onChange={set("dayparts")} />
        </>
      ) : null}
      {f.format !== "taxi_top" ? (
        <>
          <Field id="bk-bikes" label="Bikes"><Input type="number" min={1} max={500} {...typed("bikes")} /></Field>
          <Field id="bk-sides" label="Sides per bike">
            <Choice id="bk-sides" value={f.bikeSides} onChange={set("bikeSides")} options={bikeSidesOptions.map((o) => ({ value: String(o.sides), label: o.label }))} />
          </Field>
        </>
      ) : null}
      <div className="sm:col-span-2">
        <Field id="bk-notes" label="Notes (optional)"><Textarea rows={3} maxLength={2000} {...typed("notes")} /></Field>
      </div>
    </div>
  )
}

export type ContactForm = { contactName: string; email: string; phone: string }

export function readContact(c: ContactForm): { contact: Contact } | { error: string } {
  const email = c.email.trim() || null
  const phone = c.phone.trim() || null
  if (!c.contactName.trim()) return { error: "Enter who you spoke to" }
  if (!email && !phone) return { error: "Enter a phone number or an email" }
  return { contact: { contactName: c.contactName.trim(), email, phone } }
}

export function ContactFields({ value, onChange }: { value: ContactForm; onChange: (next: ContactForm) => void }) {
  const typed = (key: keyof ContactForm) => ({ id: `bk-${key}`, value: value[key], onChange: (e: { target: { value: string } }) => onChange({ ...value, [key]: e.target.value }) })
  return (
    <>
      <Field id="bk-contactName" label="Contact name"><Input {...typed("contactName")} maxLength={120} /></Field>
      <Field id="bk-email" label="Email" hint="Where the payment link goes. Read it back to them."><Input type="email" {...typed("email")} /></Field>
      <Field id="bk-phone" label="Phone"><Input type="tel" maxLength={40} {...typed("phone")} /></Field>
    </>
  )
}

export function FormError({ children }: { children: ReactNode }) {
  return children ? <p role="alert" className="text-sm text-destructive">{children}</p> : null
}

/** Button that runs one async action and shows its own spinner. */
export function ActionButton({ run, children, ...props }: Omit<React.ComponentProps<typeof Button>, "onClick"> & { run: () => Promise<unknown> }) {
  const [busy, setBusy] = useState(false)
  return (
    <Button
      {...props}
      loading={busy}
      onClick={() => {
        setBusy(true)
        void run().finally(() => setBusy(false))
      }}
    >
      {children}
    </Button>
  )
}
