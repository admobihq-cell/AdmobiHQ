"use client"

import Link from "next/link"

import { zodResolver } from "@hookform/resolvers/zod"
import { useForm } from "react-hook-form"

import { Button } from "@workspace/ui/components/button"
import { Input } from "@workspace/ui/components/input"
import { Label } from "@workspace/ui/components/label"
import { Textarea } from "@workspace/ui/components/textarea"
import type { FleetLeadInput } from "@/lib/validation/lead-schemas"
import { fleetLeadSchema } from "@/lib/validation/lead-schemas"

import { ApiErrorBanner } from "@workspace/ui/components/api-error-banner"
import { FormSection } from "@/components/forms/form-section"
import { FormSelect } from "@/components/forms/form-select"
import { HoneypotField } from "@/components/forms/honeypot-field"
import { SubmissionSuccess } from "@/components/forms/submission-success"
import { useLeadForm } from "@/components/forms/use-lead-form"

export default function PartnerFleetForm() {
  const {
    submitted,
    submitError,
    dismissError,
    honeypot,
    setHoneypot,
    submit,
    reset: resetLeadForm,
  } = useLeadForm({ endpoint: "/leads" })

  const form = useForm<FleetLeadInput>({
    resolver: zodResolver(fleetLeadSchema),
    defaultValues: {
      audience: "fleet",
      fleetOrCompanyName: "",
      primaryContactName: "",
      email: "",
      phone: "",
      city: "Nairobi",
      fleetTypes: [],
      vehicleCount: 1,
      vehiclesActive: "yes",
      taxiCount: undefined,
      bikeCount: undefined,
      operatingCities: [],
      evStatus: "none",
      notes: "",
      consent: false,
    },
  })

  const { register, handleSubmit, setValue, watch, control, formState } = form
  // eslint-disable-next-line react-hooks/incompatible-library
  const fleetTypesWatch = watch("fleetTypes").slice()
  const operatingCitiesWatch = watch("operatingCities")?.slice() ?? []
  const radioClass =
    "border-input accent-primary size-4 shrink-0 rounded-full border"

  function toggleOperatingCity(key: "Nairobi" | "Mombasa" | "Kisumu") {
    const curr = operatingCitiesWatch.slice()
    const next = curr.includes(key)
      ? curr.filter((v) => v !== key)
      : [...curr, key]
    setValue("operatingCities", next, { shouldValidate: true })
  }

  function toggleFleetType(key: "taxi" | "delivery_bike") {
    const curr = fleetTypesWatch.slice()
    const next = curr.includes(key)
      ? curr.filter((v) => v !== key)
      : [...curr, key]
    setValue("fleetTypes", next, { shouldValidate: true })
  }

  function setBothFleetTypes() {
    setValue(
      "fleetTypes",
      fleetTypesWatch.length === 2 &&
        fleetTypesWatch.includes("taxi") &&
        fleetTypesWatch.includes("delivery_bike")
        ? []
        : ["taxi", "delivery_bike"],
      { shouldValidate: true }
    )
  }

  async function onSubmit(data: FleetLeadInput) {
    await submit(data)
  }

  function handleReset() {
    form.reset()
    resetLeadForm()
  }

  if (submitted) {
    return (
      <SubmissionSuccess
        title="Thanks, we'll be in touch"
        steps={[
          { label: "Fleet details received", when: "Just now" },
          { label: "We send over the partnership deck" },
          { label: "We follow up with onboarding steps and terms sized to your fleet", when: "In 3 to 7 working days" },
        ]}
        onReset={handleReset}
      />
    )
  }

  return (
    <form className="space-y-8 sm:space-y-10" noValidate onSubmit={handleSubmit(onSubmit)}>
      <FormSection title="Your company">
        <div className="grid gap-2">
          <Label htmlFor="pf-co">Fleet or company name *</Label>
          <Input
            id="pf-co"
            {...register("fleetOrCompanyName")}
            aria-invalid={!!formState.errors.fleetOrCompanyName}
          />
          {formState.errors.fleetOrCompanyName ? (
            <p className="text-xs font-medium text-destructive" role="alert">
              {formState.errors.fleetOrCompanyName.message}
            </p>
          ) : null}
        </div>

        <div className="grid gap-2">
          <Label htmlFor="pf-name">Primary contact name *</Label>
          <Input
            id="pf-name"
            {...register("primaryContactName")}
            aria-invalid={!!formState.errors.primaryContactName}
          />
          {formState.errors.primaryContactName ? (
            <p className="text-xs font-medium text-destructive" role="alert">
              {formState.errors.primaryContactName.message}
            </p>
          ) : null}
        </div>

        <div className="grid gap-2">
          <Label htmlFor="pf-email">Email *</Label>
          <Input
            id="pf-email"
            type="email"
            autoComplete="email"
            {...register("email")}
          />
          {formState.errors.email ? (
            <p className="text-xs font-medium text-destructive" role="alert">
              {formState.errors.email.message}
            </p>
          ) : null}
        </div>

        <div className="grid gap-2">
          <Label htmlFor="pf-phone">Phone / WhatsApp *</Label>
          <Input
            id="pf-phone"
            type="tel"
            autoComplete="tel"
            {...register("phone")}
          />
          {formState.errors.phone ? (
            <p className="text-xs font-medium text-destructive" role="alert">
              {formState.errors.phone.message}
            </p>
          ) : null}
        </div>
      </FormSection>

      <FormSection title="Your fleet">
        <div className="grid gap-2">
          <Label htmlFor="pf-city">City of operation *</Label>
          <FormSelect
            id="pf-city"
            control={control}
            name="city"
            options={[
              { value: "Nairobi", label: "Nairobi" },
              { value: "Mombasa", label: "Mombasa" },
              { value: "Kisumu", label: "Kisumu" },
            ]}
          />
        </div>

        <div className="grid gap-2">
          <Label htmlFor="pf-count">Number of vehicles available *</Label>
          <Input
            id="pf-count"
            type="number"
            min={1}
            step={1}
            {...register("vehicleCount", { valueAsNumber: true })}
          />
          {formState.errors.vehicleCount ? (
            <p className="text-xs font-medium text-destructive" role="alert">
              {formState.errors.vehicleCount.message}
            </p>
          ) : null}
        </div>

        <fieldset className="space-y-2 sm:col-span-2">
          <legend className="mb-3 text-sm font-medium text-foreground">
            Fleet type *
          </legend>
          <div className="flex flex-wrap gap-x-6 gap-y-3">
            <label className="flex cursor-pointer items-center gap-2 text-sm text-foreground">
              <input
                type="checkbox"
                checked={fleetTypesWatch.includes("taxi")}
                onChange={() => toggleFleetType("taxi")}
                className="size-4 rounded border border-input accent-primary"
              />
              <span>Taxis</span>
            </label>
            <label className="flex cursor-pointer items-center gap-2 text-sm text-foreground">
              <input
                type="checkbox"
                checked={fleetTypesWatch.includes("delivery_bike")}
                onChange={() => toggleFleetType("delivery_bike")}
                className="size-4 rounded border border-input accent-primary"
              />
              <span>Delivery bikes</span>
            </label>
            <label className="flex cursor-pointer items-center gap-2 text-sm text-foreground">
              <input
                type="checkbox"
                checked={
                  fleetTypesWatch.includes("taxi") &&
                  fleetTypesWatch.includes("delivery_bike")
                }
                onChange={setBothFleetTypes}
                className="size-4 rounded border border-input accent-primary"
              />
              <span>Both</span>
            </label>
          </div>
          {formState.errors.fleetTypes ? (
            <p className="text-xs font-medium text-destructive" role="alert">
              {formState.errors.fleetTypes.message as string}
            </p>
          ) : null}
        </fieldset>

        <div className="grid gap-2">
          <Label htmlFor="pf-taxis">Number of taxis</Label>
          <Input
            id="pf-taxis"
            type="number"
            min={0}
            step={1}
            {...register("taxiCount", {
              setValueAs: (v) =>
                v === "" || v == null ? undefined : Number(v),
            })}
          />
          {formState.errors.taxiCount ? (
            <p className="text-xs font-medium text-destructive" role="alert">
              {formState.errors.taxiCount.message}
            </p>
          ) : null}
        </div>
        <div className="grid gap-2">
          <Label htmlFor="pf-bikes">Number of bikes</Label>
          <Input
            id="pf-bikes"
            type="number"
            min={0}
            step={1}
            {...register("bikeCount", {
              setValueAs: (v) =>
                v === "" || v == null ? undefined : Number(v),
            })}
          />
          {formState.errors.bikeCount ? (
            <p className="text-xs font-medium text-destructive" role="alert">
              {formState.errors.bikeCount.message}
            </p>
          ) : null}
        </div>

        <fieldset className="space-y-2 sm:col-span-2">
          <legend className="mb-3 text-sm font-medium text-foreground">
            Cities you operate in
          </legend>
          <div className="flex flex-wrap gap-x-6 gap-y-3">
            {(["Nairobi", "Mombasa", "Kisumu"] as const).map((city) => (
              <label
                key={city}
                className="flex cursor-pointer items-center gap-2 text-sm text-foreground"
              >
                <input
                  type="checkbox"
                  checked={operatingCitiesWatch.includes(city)}
                  onChange={() => toggleOperatingCity(city)}
                  className="size-4 rounded border border-input accent-primary"
                />
                <span>{city}</span>
              </label>
            ))}
          </div>
        </fieldset>

        <div className="grid gap-2">
          <Label htmlFor="pf-ev">
            Does your fleet include electric vehicles?
          </Label>
          <FormSelect
            id="pf-ev"
            control={control}
            name="evStatus"
            options={[
              { value: "none", label: "No, none" },
              { value: "some", label: "Yes, some" },
              { value: "mostly", label: "Mostly electric" },
              { value: "all", label: "Fully electric" },
            ]}
          />
        </div>

        <fieldset className="space-y-3">
          <legend className="mb-1 text-sm font-medium text-foreground">
            Are vehicles currently active? *
          </legend>
          <div className="flex flex-wrap gap-6">
            <label className="flex cursor-pointer items-center gap-2 text-sm text-foreground">
              <input
                type="radio"
                value="yes"
                className={radioClass}
                {...register("vehiclesActive")}
              />
              Yes
            </label>
            <label className="flex cursor-pointer items-center gap-2 text-sm text-foreground">
              <input
                type="radio"
                value="no"
                className={radioClass}
                {...register("vehiclesActive")}
              />
              No
            </label>
            <label className="flex cursor-pointer items-center gap-2 text-sm text-foreground">
              <input
                type="radio"
                value="some"
                className={radioClass}
                {...register("vehiclesActive")}
              />
              Some
            </label>
          </div>
        </fieldset>
      </FormSection>

      <FormSection title="Anything else">
        <div className="grid gap-2 sm:col-span-2">
          <Label htmlFor="pf-notes">Additional notes (optional)</Label>
          <Textarea
            id="pf-notes"
            rows={3}
            className="min-h-20"
            {...register("notes")}
          />
        </div>
      </FormSection>

      <div className="space-y-6">
        <label className="flex items-start gap-3 text-sm text-foreground">
          <input
            type="checkbox"
            className="mt-1 size-4 shrink-0 rounded border border-input accent-primary"
            {...register("consent")}
          />
          <span>
            I agree to the{" "}
            <Link
              href="/privacy"
              className="text-primary underline-offset-4 hover:underline"
            >
              privacy policy
            </Link>{" "}
            and understand these are the working terms described above.
          </span>
        </label>
        {formState.errors.consent ? (
          <p className="text-xs font-medium text-destructive" role="alert">
            {formState.errors.consent.message}
          </p>
        ) : null}

        {submitError ? (
          <ApiErrorBanner message={submitError} onDismiss={dismissError} />
        ) : null}

        <HoneypotField value={honeypot} onChange={setHoneypot} />

        <Button
          type="submit"
          className="w-full"
          disabled={formState.isSubmitting}
          loading={formState.isSubmitting}
          loadingText="Sending…"
          size="lg"
        >
          Request partnership deck
        </Button>
      </div>
    </form>
  )
}
