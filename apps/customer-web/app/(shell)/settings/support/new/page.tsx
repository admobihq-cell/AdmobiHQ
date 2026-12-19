import { SETTINGS_SURFACE } from "@/components/settings/settings-card"
import { IdentityPanel } from "@/components/settings/identity-panel"
import { NewRequestChrome } from "@/components/support/new-request-chrome"
import { NewSupportRequestForm } from "@/components/support/new-support-request-form"

export const metadata = { title: "New request" }

/**
 * A route rendered as a full-screen overlay, the same treatment as
 * `/campaigns/new` — a support request is often half-written and abandoned,
 * and a sheet loses it on reload and can't be linked to.
 */
export default async function NewSupportRequestPage({
  searchParams,
}: {
  searchParams: Promise<{ category?: string; subject?: string }>
}) {
  const { category, subject } = await searchParams
  return (
    <NewRequestChrome>
      <div className="w-full space-y-6">
        <IdentityPanel
          title={<h1>New request</h1>}
          subtitle="Tell us what's going on. The team usually replies within one business day, by email and here."
        />

        <div className={`rounded-lg bg-card p-6 sm:p-8 ${SETTINGS_SURFACE}`}>
          <NewSupportRequestForm initialCategory={category} initialSubject={subject} />
        </div>
      </div>
    </NewRequestChrome>
  )
}
