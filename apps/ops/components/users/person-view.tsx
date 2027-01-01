"use client"

import { useState } from "react"
import Link from "next/link"
import { useQuery } from "@tanstack/react-query"
import { ArrowLeft } from "lucide-react"
import { orgConfirmName, type AccountPersonDto, type PlatformUserType } from "@workspace/ops-contracts"
import { isSignInServiceDown, SIGN_IN_DOWN_HELP } from "@workspace/ops-contracts/account-control-ui"
import { formatApiError, OpsApiError } from "@workspace/ops-api-client"

import { ApiErrorBanner } from "@workspace/ui/components/api-error-banner"
import { Button } from "@workspace/ui/components/button"
import { Skeleton } from "@workspace/ui/components/skeleton"
import { AccountControlsCard } from "@/components/access/account-controls-card"
import { RestrictDialog } from "@/components/access/restrict-dialog"
import { StaffHistoryCard } from "@/components/access/staff-history-card"
import { StaffNotesCard } from "@/components/access/staff-notes-card"
import { personKey, personTarget, type AccessTarget } from "@/components/access/target"
import { UserStatus } from "@/components/users/user-status"
import { SectionCard, SectionRow, SectionRows } from "@/components/ui/section-card"
import { formatDate, formatDateTime, formatLabel } from "@/lib/format"
import { useOpsClient } from "@/lib/ops-client"

const LIST = { customers: { href: "/users/customers", label: "Customers" }, drivers: { href: "/users", label: "Drivers" } }
const link = "font-medium text-primary underline underline-offset-4"

function BackLink({ type }: { type: PlatformUserType }) {
  return (
    <Button variant="ghost" size="icon-sm" asChild>
      <Link href={LIST[type].href}>
        <ArrowLeft aria-hidden />
        <span className="sr-only">Back to {LIST[type].label}</span>
      </Link>
    </Button>
  )
}

/** Things to know before blocking someone. They're for staff to weigh; nothing acts on them. */
function Hints({ person }: { person: AccountPersonDto }) {
  const { org, repeatSignup, otherAccount, isStaffEmail } = person
  const hints = [
    org?.soleOwner ? (
      <>
        They are the only owner of {orgConfirmName(org)}. If you block them, nobody can run it.{" "}
        <Link href={`/advertiser-orgs/${org.id}?move=owner`} className={link}>
          Move ownership first
        </Link>
      </>
    ) : null,
    repeatSignup ? (
      <>
        This may be someone signing up again. The same {repeatSignup.matched === "email" ? "email address" : "phone number"} was on an account banned on {formatDate(repeatSignup.bannedAt)}. It isn&apos;t proof: people share phones and
        numbers change hands.
      </>
    ) : null,
    otherAccount ? (
      <>
        The same email has {otherAccount.type === "drivers" ? "a driver" : "an advertiser"} account too. What you do here doesn&apos;t touch it.{" "}
        <Link href={`/users/${otherAccount.type}/${otherAccount.id}`} className={link}>
          Open that account
        </Link>
      </>
    ) : null,
    isStaffEmail ? <>This is an Admobi email address, so it may be a colleague.</> : null,
  ].filter((hint) => hint !== null)
  if (hints.length === 0) return null
  return (
    <ul className="space-y-2">
      {hints.map((hint, i) => (
        <li key={i} className="rounded-lg border border-amber-500/40 bg-amber-500/10 px-3 py-2.5 text-sm [overflow-wrap:anywhere]">
          {hint}
        </li>
      ))}
    </ul>
  )
}

/** Clerk is down, so there is no page to show. A ban still works, by user id. */
function SignInDown({ target, onRetry }: { target: AccessTarget; onRetry: () => void }) {
  const [banning, setBanning] = useState(false)
  const [done, setDone] = useState(false)
  return (
    <SectionCard title="We can't show this person right now">
      <div className="space-y-4 text-sm">
        <p>{SIGN_IN_DOWN_HELP}</p>
        <p className="[overflow-wrap:anywhere]">
          User id: <code className="select-all font-mono text-xs">{target.id}</code>
        </p>
        {done ? (
          <p role="status" className="rounded-lg border bg-muted/50 px-3 py-2.5">
            The ban is in place. We couldn&apos;t sign them out yet, so open this page again later and choose Sign out everywhere.
          </p>
        ) : null}
        <div className="flex flex-wrap gap-2">
          <Button onClick={onRetry}>Try again</Button>
          {done ? null : (
            <Button variant="destructive" onClick={() => setBanning(true)}>
              Ban with the user id
            </Button>
          )}
        </div>
      </div>
      {banning ? (
        <RestrictDialog
          target={target}
          kind="ban"
          before={{ restrictions: [] }}
          onClose={() => setBanning(false)}
          onDone={() => {
            setBanning(false)
            setDone(true)
          }}
        />
      ) : null}
    </SectionCard>
  )
}

export function PersonView({ type, id }: { type: PlatformUserType; id: string }) {
  const client = useOpsClient()
  const query = useQuery({ queryKey: personKey(type, id), queryFn: () => client.users.get(type, id) })
  const person = query.data

  if (!person) {
    const missing = query.error instanceof OpsApiError && query.error.status === 404
    return (
      <div className="flex flex-1 flex-col gap-6">
        <div className="flex items-center gap-3">
          <BackLink type={type} />
          <h1 className="text-xl font-semibold tracking-tight">{type === "drivers" ? "Driver" : "Customer"}</h1>
        </div>
        {query.isLoading ? (
          <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_380px]" aria-busy="true" aria-label="Loading">
            <Skeleton className="h-72 rounded-xl" />
            <Skeleton className="h-72 rounded-xl" />
          </div>
        ) : isSignInServiceDown(query.error) ? (
          <SignInDown target={personTarget(client, type, id, null)} onRetry={() => void query.refetch()} />
        ) : missing ? (
          <p className="rounded-lg border border-dashed bg-muted/20 px-6 py-16 text-center text-sm">We can&apos;t find this person. They may have deleted their account.</p>
        ) : (
          <ApiErrorBanner message={formatApiError(query.error)} onRetry={() => void query.refetch()} />
        )}
      </div>
    )
  }

  const { user, org, driver } = person
  const target = personTarget(client, type, id, user.name)
  return (
    <div className="flex w-full flex-1 flex-col gap-6">
      <div className="flex flex-wrap items-center gap-3">
        <BackLink type={type} />
        <div className="min-w-0 flex-1">
          <h1 className="text-xl font-semibold tracking-tight [overflow-wrap:anywhere]">{user.name}</h1>
          <p className="text-sm text-muted-foreground">{type === "drivers" ? "Driver" : "Customer"}</p>
        </div>
        <UserStatus user={user} />
      </div>

      <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_380px]">
        {/* First on a phone, so what's in force is read before anything else. */}
        <div className="flex min-w-0 flex-col gap-6 xl:order-2">
          <AccountControlsCard key={id} target={target} page={person} warning={<Hints person={person} />} />
          <SectionCard title="Details" flush>
            <SectionRows>
              <SectionRow label="Email" value={user.email ?? "—"} />
              <SectionRow label="Phone" value={user.phone ?? "—"} />
              {user.company ? <SectionRow label="Company" value={user.company} /> : null}
              <SectionRow label="Joined" value={formatDateTime(user.createdAt)} />
              {org ? (
                <>
                  <SectionRow
                    label="Organization"
                    value={
                      <Link href={`/advertiser-orgs/${org.id}`} className={link}>
                        {orgConfirmName(org)}
                      </Link>
                    }
                  />
                  <SectionRow label="Role" value={org.isOwner ? "Owner" : (org.roleName ?? "Member")} />
                </>
              ) : null}
              {driver ? (
                <>
                  <SectionRow
                    label="Application"
                    value={
                      <Link href={`/driver-applications/${driver.profileId}`} className={link}>
                        {formatLabel(driver.status)}
                      </Link>
                    }
                  />
                  <SectionRow label="City" value={driver.city ?? "—"} />
                </>
              ) : null}
              <SectionRow label="User id" value={<code className="select-all font-mono text-xs">{id}</code>} />
            </SectionRows>
          </SectionCard>
        </div>
        <div className="flex min-w-0 flex-col gap-6">
          <StaffNotesCard key={id} target={target} page={person} />
          <StaffHistoryCard timeline={person.timeline} />
        </div>
      </div>
    </div>
  )
}
