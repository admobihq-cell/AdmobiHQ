"use client"

import { useEffect, useMemo, useState } from "react"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { useAuth, useUser } from "@clerk/nextjs"
import Link from "next/link"
import { ChevronRight, Database, Inbox } from "lucide-react"
import { toast } from "sonner"

import { Button } from "@workspace/ui/components/button"
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@workspace/ui/components/card"
import { Input } from "@workspace/ui/components/input"
import { Label } from "@workspace/ui/components/label"
import { Textarea } from "@workspace/ui/components/textarea"
import { cn } from "@workspace/ui/lib/utils"

import { CaseListSkeleton } from "@/components/skeletons/case-list-skeleton"
import { SupportStatusBadge } from "@/components/support-status-badge"
import { useDriverSession } from "@/lib/auth/driver-session"
import {
  createSupportCase,
  getStoredIdentity,
  listMySupportCases,
  listMySupportCasesForAccount,
} from "@/lib/support-client"
import { CategoryIcon, SUPPORT_CATEGORIES } from "@/lib/support-categories"

type Category = (typeof SUPPORT_CATEGORIES)[number]["value"]

/** `initialCategory` / `initialSubject` come from the URL, so links such as
 * "Request data deletion" open the form already filled in. */
export function SupportClient({
  initialCategory,
  initialSubject,
}: {
  initialCategory?: string
  initialSubject?: string
} = {}) {
  const session = useDriverSession()
  const { getToken } = useAuth()
  const { user } = useUser()
  const queryClient = useQueryClient()

  // Signed in: start from the account's name and email, as customer-web does.
  const [name, setName] = useState(user?.fullName ?? "")
  const [email, setEmail] = useState(user?.primaryEmailAddress?.emailAddress ?? "")
  // Signed in, we already know who they are: no name or email fields.
  const accountEmail = session.status === "authenticated" ? user?.primaryEmailAddress?.emailAddress : undefined
  const [category, setCategory] = useState<Category>(
    SUPPORT_CATEGORIES.find((c) => c.value === initialCategory)?.value ?? "driver",
  )
  const [subject, setSubject] = useState(initialSubject?.slice(0, 200) ?? "")
  const [message, setMessage] = useState("")

  // getStoredIdentity() guards its own localStorage access for SSR/private
  // browsing, so it's safe to call during render — memoized on session
  // status (and identityVersion, bumped after a first-time submission
  // stores an identity) so it's not re-parsed on every render.
  const [identityVersion, setIdentityVersion] = useState(0)
  const identity = useMemo(
    () => (session.status === "anonymous" ? getStoredIdentity() : null),
    [session.status, identityVersion],
  )

  useEffect(() => {
    if (!identity) return
    setName(identity.name)
    setEmail(identity.email)
  }, [identity])

  // Signed in: list by account, so cases from every device show and nothing
  // depends on the email-level identity token (which anyone who first used
  // that email can hold). The identity path is only for signed-out visitors.
  const isAuthenticated = session.status === "authenticated"
  const casesQuery = useQuery({
    queryKey: isAuthenticated ? ["driver-support-cases", "account"] : ["driver-support-cases"],
    queryFn: async () => {
      if (isAuthenticated) {
        const token = await getToken()
        return token ? listMySupportCasesForAccount(token) : []
      }
      return listMySupportCases()
    },
    enabled: isAuthenticated || Boolean(identity),
  })
  const cases = casesQuery.data ?? []
  // Keep showing the skeleton while the session is still resolving (before
  // `identity` can even be known) so a first-time-this-tab visitor doesn't
  // flash the "no requests yet" empty state before the query has a chance
  // to run.
  const loadingCases =
    session.status === "loading" || ((isAuthenticated || Boolean(identity)) && casesQuery.isLoading)

  const createCaseMutation = useMutation({
    mutationFn: async (input: Parameters<typeof createSupportCase>[0]) =>
      createSupportCase(input, isAuthenticated ? await getToken() : null),
    onSuccess: (created) => {
      setSubject("")
      setMessage("")
      toast.success(`Request sent — case #${created.id}`)
      // A first-time submitter has no `identity` yet, so casesQuery has been
      // sitting disabled — createSupportCase persists the identity to
      // localStorage as a side effect, so bump the version to re-derive
      // `identity` and flip the query enabled, in addition to invalidating.
      setIdentityVersion((v) => v + 1)
      void queryClient.invalidateQueries({ queryKey: ["driver-support-cases"] })
    },
    onError: (err) => toast.error(err instanceof Error ? err.message : "Couldn't send your request."),
  })
  const submitting = createCaseMutation.isPending

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    if (submitting || session.status === "loading") return
    const contactName = accountEmail ? user?.fullName?.trim() || accountEmail.split("@")[0]! : name.trim()
    const contactEmail = accountEmail ?? email.trim()
    if (!contactName || !contactEmail || !subject.trim() || !message.trim()) {
      toast.error(accountEmail ? "Fill in the subject and message." : "Fill in your name, email, subject, and message.")
      return
    }
    createCaseMutation.mutate({
      contact_name: contactName,
      contact_email: contactEmail,
      anonymous_device_id: session.deviceId,
      category,
      subject: subject.trim(),
      message: message.trim(),
    })
  }

  return (
    <div className="flex flex-1 flex-col gap-8">
      <div className="space-y-1">
        <h1 className="text-xl font-semibold tracking-tight text-foreground">Help &amp; contact</h1>
        <p className="max-w-2xl text-sm text-muted-foreground">
          Reach the Admobi team about earnings, routes, deliveries, or anything else — we
          usually reply within one business day.
        </p>
      </div>

      <div className="grid gap-8 lg:grid-cols-[1fr_340px] lg:items-start">
        <Card>
          <CardHeader>
            <CardTitle>New request</CardTitle>
            <CardDescription>
              We&apos;ll email {accountEmail ?? "you at the address below"} when the team replies.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <form className="flex flex-col gap-5" onSubmit={handleSubmit}>
              {accountEmail ? null : (
                <div className="grid gap-4 sm:grid-cols-2">
                  <div className="flex flex-col gap-1.5">
                    <Label htmlFor="support-name">Your name</Label>
                    <Input
                      id="support-name"
                      value={name}
                      onChange={(e) => setName(e.target.value)}
                      placeholder={user?.fullName ?? "Jane Doe"}
                    />
                  </div>
                  <div className="flex flex-col gap-1.5">
                    <Label htmlFor="support-email">Email</Label>
                    <Input
                      id="support-email"
                      type="email"
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      placeholder={user?.primaryEmailAddress?.emailAddress ?? "you@example.com"}
                    />
                  </div>
                </div>
              )}

              <fieldset className="flex flex-col gap-1.5">
                <legend className="mb-0.5 text-sm font-medium text-foreground">Category</legend>
                <div className="grid grid-cols-3 gap-2 sm:grid-cols-4">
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
                  rows={5}
                />
              </div>

              <Button type="submit" disabled={submitting} className="self-start">
                {submitting ? "Sending…" : "Send request"}
              </Button>
            </form>
          </CardContent>
        </Card>

        <div className="flex flex-col gap-3 lg:sticky lg:top-6">
          <h2 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
            My requests
          </h2>

          {loadingCases ? (
            <CaseListSkeleton rows={3} />
          ) : cases.length === 0 ? (
            <div className="flex flex-col items-start gap-2 rounded-lg border border-dashed border-border p-5">
              <Inbox className="size-4.5 text-muted-foreground" aria-hidden />
              <p className="text-sm text-muted-foreground">
                Requests you send will show up here on this device.
              </p>
            </div>
          ) : (
            <div className="flex flex-col gap-2">
              {cases.map((item) => (
                <Link
                  key={item.id}
                  href={`/settings/support/${item.id}`}
                  className="flex items-center gap-3 rounded-lg border bg-card p-3.5 text-sm transition-colors hover:border-foreground/20 hover:bg-accent"
                >
                  <div className="flex size-8 shrink-0 items-center justify-center rounded-md bg-muted text-muted-foreground">
                    <CategoryIcon value={item.category} className="size-4" />
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="truncate font-medium">{item.subject}</p>
                    <p className="text-xs text-muted-foreground">
                      #{item.id} · {new Date(item.created_at).toLocaleDateString("en-KE", { day: "numeric", month: "short", year: "numeric", timeZone: "Africa/Nairobi" })}
                    </p>
                  </div>
                  <SupportStatusBadge status={item.status} />
                  <ChevronRight className="size-4 shrink-0 text-muted-foreground" aria-hidden />
                </Link>
              ))}
            </div>
          )}

          <div className="mt-3 flex flex-col gap-3 rounded-lg border bg-card p-4">
            <div className="flex items-center gap-2">
              <Database className="size-4 text-primary" aria-hidden />
              <h2 className="text-sm font-medium">Your data</h2>
            </div>
            <p className="text-xs leading-relaxed text-muted-foreground">
              Download what we hold about you, or ask us to delete it. You can also delete your
              account yourself in Profile &amp; sign-in.
            </p>
            <div className="flex flex-wrap gap-2">
              <Button asChild size="sm" variant="outline">
                <Link href="/settings/data">Download your data</Link>
              </Button>
              <Button
                size="sm"
                variant="outline"
                onClick={() => {
                  setCategory("privacy")
                  setSubject("Data deletion request")
                  if (!message.trim()) {
                    setMessage("Please delete the personal data Admobi holds about me.")
                  }
                  document.getElementById("support-subject")?.focus()
                }}
              >
                Request data deletion
              </Button>
            </div>
          </div>
        </div>
      </div>
    </div>
  )
}
