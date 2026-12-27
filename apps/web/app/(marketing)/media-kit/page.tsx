"use client"

import { zodResolver } from "@hookform/resolvers/zod"
import { useForm } from "react-hook-form"

import { Button } from "@workspace/ui/components/button"
import { Input } from "@workspace/ui/components/input"
import { Label } from "@workspace/ui/components/label"
import type { MediaKitInput } from "@/lib/validation/lead-schemas"
import { mediaKitSchema } from "@/lib/validation/lead-schemas"

import { ApiErrorBanner } from "@workspace/ui/components/api-error-banner"
import { HoneypotField } from "@/components/forms/honeypot-field"
import { SubmissionSuccess } from "@/components/forms/submission-success"
import { useLeadForm } from "@/components/forms/use-lead-form"
import { Container } from "@/components/landing/container"

export default function MediaKitPage() {
  const { submitted, submitError, dismissError, honeypot, setHoneypot, submit, reset: resetLeadForm } =
    useLeadForm({ endpoint: "/media-kit" })

  const {
    register,
    handleSubmit,
    reset,
    formState: { errors, isSubmitting },
  } = useForm<MediaKitInput>({
    resolver: zodResolver(mediaKitSchema),
    defaultValues: { name: "", email: "", company: "", role: "", useCase: "" },
  })

  async function onSubmit(data: MediaKitInput) {
    await submit(data)
  }

  function handleReset() {
    reset()
    resetLeadForm()
  }

  return (
    <div className="border-b border-border py-12 sm:py-20">
      <Container className="max-w-2xl">
        <h1 className="text-3xl font-semibold tracking-tight text-foreground sm:text-[2rem]">
          Media kit
        </h1>
        <p className="text-muted-foreground mt-4 leading-relaxed">
          Specifications for taxi-top LED screens and delivery bike boxes: panel sizes, accepted file
          formats, and colour, video and legibility guidance for artwork.
        </p>
        <p className="text-muted-foreground mt-3 text-sm leading-relaxed">
          Submit your details below and we email you the creative spec sheet as a PDF: panel sizes,
          file formats and how to make artwork that reads on an LED screen.
        </p>

        {submitted ? (
          <div className="mt-10">
            <SubmissionSuccess
              title="The media kit is on its way"
              steps={[
                { label: "Request received", when: "Just now" },
                { label: "The kit lands in your inbox: panel specs and creative guidance" },
                { label: "Drop it into your next brief" },
              ]}
              onReset={handleReset}
            />
          </div>
        ) : (
          <form className="mt-10 grid gap-x-4 gap-y-5 sm:grid-cols-2" noValidate onSubmit={handleSubmit(onSubmit)}>
            <div className="grid gap-2">
              <Label htmlFor="mk-name">Name *</Label>
              <Input id="mk-name" autoComplete="name" {...register("name")} />
              {errors.name ? (
                <p className="text-destructive text-xs font-medium" role="alert">
                  {errors.name.message}
                </p>
              ) : null}
            </div>
            <div className="grid gap-2">
              <Label htmlFor="mk-email">Work email *</Label>
              <Input id="mk-email" type="email" autoComplete="email" {...register("email")} />
              {errors.email ? (
                <p className="text-destructive text-xs font-medium" role="alert">
                  {errors.email.message}
                </p>
              ) : null}
            </div>
            <div className="grid gap-2">
              <Label htmlFor="mk-company">Company (optional)</Label>
              <Input id="mk-company" autoComplete="organization" maxLength={120} {...register("company")} />
            </div>
            <div className="grid gap-2">
              <Label htmlFor="mk-role">Your role (optional)</Label>
              <Input id="mk-role" autoComplete="organization-title" maxLength={120} {...register("role")} />
            </div>
            <div className="grid gap-2 sm:col-span-2">
              <Label htmlFor="mk-usecase">What are you evaluating Admobi for? (optional)</Label>
              <Input id="mk-usecase" maxLength={2000} {...register("useCase")} />
            </div>
            {submitError ? (
              <div className="sm:col-span-2">
                <ApiErrorBanner message={submitError} onDismiss={dismissError} />
              </div>
            ) : null}
            <HoneypotField value={honeypot} onChange={setHoneypot} />
            <Button
              type="submit"
              size="lg"
              className="mt-1 sm:col-span-2 sm:justify-self-start"
              disabled={isSubmitting}
              loading={isSubmitting}
              loadingText="Sending…"
            >
              Send me the kit
            </Button>
          </form>
        )}
      </Container>
    </div>
  )
}
