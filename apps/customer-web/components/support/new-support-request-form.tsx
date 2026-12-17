"use client"

import { useState, type FormEvent } from "react"
import { useAuth, useUser } from "@clerk/nextjs"
import { useRouter } from "next/navigation"
import { toast } from "sonner"

import { Button } from "@workspace/ui/components/button"
import { Input } from "@workspace/ui/components/input"
import { Label } from "@workspace/ui/components/label"
import { Textarea } from "@workspace/ui/components/textarea"
import { cn } from "@workspace/ui/lib/utils"

import { useCustomerSession } from "@/lib/auth/customer-session"
import { createSupportCase, getStoredIdentity } from "@/lib/support-client"
import { SUPPORT_CATEGORIES } from "@/lib/support-categories"

/** `initialCategory` / `initialSubject` come from the URL, so links such as
 * "Request data deletion" open the form already filled in. */
export function NewSupportRequestForm({
  initialCategory,
  initialSubject,
}: {
  initialCategory?: string
  initialSubject?: string
} = {}) {
  const router = useRouter()
  const session = useCustomerSession()
  const { getToken } = useAuth()
  const { user } = useUser()
  const identity = getStoredIdentity()

  const [name, setName] = useState(identity?.name ?? user?.fullName ?? "")
  const [email, setEmail] = useState(
    identity?.email ?? user?.primaryEmailAddress?.emailAddress ?? "",
  )
  const [category, setCategory] = useState<(typeof SUPPORT_CATEGORIES)[number]["value"]>(
    SUPPORT_CATEGORIES.find((c) => c.value === initialCategory)?.value ?? "general",
  )
  const [subject, setSubject] = useState(initialSubject?.slice(0, 200) ?? "")
  const [message, setMessage] = useState(
    initialCategory === "privacy" && initialSubject === "Data deletion request"
      ? "Please delete the personal data Admobi holds about me."
      : "",
  )
  const [submitting, setSubmitting] = useState(false)

  async function handleSubmit(e: FormEvent) {
    e.preventDefault()
    if (submitting || session.status === "loading") return
    if (!name.trim() || !email.trim() || !subject.trim() || !message.trim()) {
      toast.error("Fill in your name, email, subject, and message.")
      return
    }

    setSubmitting(true)
    try {
      const token = session.status === "authenticated" ? await getToken() : null
      const created = await createSupportCase(
        {
          contact_name: name.trim(),
          contact_email: email.trim(),
          anonymous_device_id: session.deviceId,
          category,
          subject: subject.trim(),
          message: message.trim(),
        },
        token,
      )
      toast.success(`Request sent — case #${created.id}`)
      router.replace(`/settings/support/${created.id}`)
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Couldn't send your request.")
      setSubmitting(false)
    }
  }

  return (
    <form onSubmit={handleSubmit} className="flex flex-col gap-6">
      <div className="grid gap-4 sm:grid-cols-2">
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="support-name">Your name</Label>
          <Input
            id="support-name"
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="Jane Doe"
            autoComplete="name"
          />
        </div>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="support-email">Email</Label>
          <Input
            id="support-email"
            type="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="you@example.com"
            autoComplete="email"
          />
        </div>
      </div>

      <fieldset className="flex flex-col gap-1.5">
        <legend className="mb-0.5 text-sm font-medium text-foreground">Category</legend>
        <div className="grid grid-cols-3 gap-2 sm:grid-cols-6">
          {SUPPORT_CATEGORIES.map(({ value, label, icon: Icon }) => {
            const active = category === value
            return (
              <button
                key={value}
                type="button"
                aria-pressed={active}
                onClick={() => setCategory(value)}
                className={cn(
                  "flex flex-col items-center gap-1.5 rounded-lg border px-2 py-3 text-center transition-colors",
                  active
                    ? "border-primary bg-primary/[0.06] text-primary"
                    : "border-input text-muted-foreground hover:border-foreground/25 hover:text-foreground",
                )}
              >
                <Icon className="size-4.5" strokeWidth={2} aria-hidden />
                <span className="text-xs font-medium">{label}</span>
              </button>
            )
          })}
        </div>
      </fieldset>

      <div className="flex flex-col gap-1.5">
        <Label htmlFor="support-subject">Subject</Label>
        <Input
          id="support-subject"
          value={subject}
          onChange={(e) => setSubject(e.target.value)}
          placeholder="What's this about?"
        />
      </div>

      <div className="flex flex-col gap-1.5">
        <Label htmlFor="support-message">Message</Label>
        <Textarea
          id="support-message"
          value={message}
          onChange={(e) => setMessage(e.target.value)}
          placeholder="Tell us what's going on"
          rows={8}
        />
      </div>

      <div className="flex flex-wrap items-center gap-3 pt-1">
        <Button type="submit" loading={submitting} loadingText="Sending…">
          Send request
        </Button>
        <p className="text-xs text-muted-foreground">
          You&apos;ll be taken to the conversation once it&apos;s sent.
        </p>
      </div>
    </form>
  )
}
