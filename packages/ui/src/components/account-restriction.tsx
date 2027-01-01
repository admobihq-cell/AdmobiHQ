"use client"

import { createContext, useContext, useEffect, useMemo, useRef, useState, useSyncExternalStore, type ComponentProps, type ReactNode } from "react"
import { ShieldAlert } from "lucide-react"
import type { AccountRestrictionNotice, AccountStatusDto } from "@workspace/ops-contracts"
import { blockedReason, gateCopy, watchAccount, type AccountWatcher, type GateApp } from "@workspace/ops-contracts/account-gate"

import { Button } from "@workspace/ui/components/button"
import { cn } from "@workspace/ui/lib/utils"

const Restriction = createContext<{ notice: AccountRestrictionNotice | null; check: () => Promise<void> }>({ notice: null, check: async () => {} })

const nobody = () => null
const noChange = () => () => {}

/** Watches whether the signed-in person, or their organization, is banned or suspended. Everything under it can ask. */
export function AccountRestrictionProvider({
  userId,
  readStatus,
  onLifted,
  children,
}: {
  /** Null or undefined while nobody is signed in, or Clerk is loading. */
  userId: string | null | undefined
  readStatus: () => Promise<AccountStatusDto>
  /** Load again what was refused meanwhile. */
  onLifted: () => void
  children: ReactNode
}) {
  const latest = useRef({ readStatus, onLifted })
  useEffect(() => {
    latest.current = { readStatus, onLifted }
  })
  const [watcher, setWatcher] = useState<AccountWatcher | null>(null)
  useEffect(() => {
    if (!userId) return
    const next = watchAccount({ read: () => latest.current.readStatus(), onLifted: () => latest.current.onLifted() })
    setWatcher(next)
    const wake = () => {
      if (!document.hidden) next.wake()
    }
    document.addEventListener("visibilitychange", wake)
    window.addEventListener("online", wake)
    return () => {
      document.removeEventListener("visibilitychange", wake)
      window.removeEventListener("online", wake)
      next.stop()
      setWatcher(null)
    }
  }, [userId])
  const notice = useSyncExternalStore(watcher?.subscribe ?? noChange, watcher?.get ?? nobody, nobody)
  const value = useMemo(() => ({ notice, check: watcher?.check ?? (async () => {}) }), [notice, watcher])
  return <Restriction.Provider value={value}>{children}</Restriction.Provider>
}

/** Null unless we know there is a restriction. */
export const useAccountRestriction = (): AccountRestrictionNotice | null => useContext(Restriction).notice

/** Why starting, changing and paying are turned off, or null when they aren't. */
export function useBlockedReason(): string | null {
  const notice = useAccountRestriction()
  return notice && blockedReason(notice)
}

const BANNER_ID = "account-restriction"

/** `brief`: what still works is one press away, because the banner is on every page. */
function Words({ notice, app, brief = false }: { notice: AccountRestrictionNotice; app: GateApp; brief?: boolean }) {
  const copy = gateCopy(notice, app)
  const keeps = (
    <ul className="list-disc space-y-1 pl-5 text-sm text-muted-foreground">
      {copy.keeps.map((line) => (
        <li key={line}>{line}</li>
      ))}
    </ul>
  )
  return (
    <>
      <p className="text-sm">{copy.who}</p>
      <div className="rounded-lg border bg-muted/50 px-4 py-3">
        <p className="text-xs font-medium text-muted-foreground">Message from Admobi</p>
        <p className="mt-1 whitespace-pre-line text-sm [overflow-wrap:anywhere]">{notice.message}</p>
      </div>
      {brief ? (
        <details className="text-sm">
          <summary className="w-fit cursor-pointer rounded-sm font-medium focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none">What still works</summary>
          <div className="pt-2">{keeps}</div>
        </details>
      ) : (
        keeps
      )}
    </>
  )
}

function CheckAgain() {
  const { check } = useContext(Restriction)
  const [busy, setBusy] = useState(false)
  return (
    <Button
      variant="ghost"
      loading={busy}
      loadingText="Checking…"
      onClick={() => {
        setBusy(true)
        void check().finally(() => setBusy(false))
      }}
    >
      Check again
    </Button>
  )
}

/** In place of a page a banned or suspended person can't open. `actions` lead to the ones they still can. */
export function AccountRestrictedScreen({ app, actions }: { app: GateApp; actions: ReactNode }) {
  const notice = useAccountRestriction()
  if (!notice) return null
  return (
    <section aria-labelledby="account-restricted-title" className="mx-auto flex w-full max-w-lg flex-1 flex-col justify-center gap-5 py-8">
      <span className="flex size-11 items-center justify-center rounded-xl bg-destructive/10 text-destructive">
        <ShieldAlert className="size-5" aria-hidden />
      </span>
      <h1 id="account-restricted-title" className="text-2xl font-semibold tracking-tight">
        {gateCopy(notice, app).title}
      </h1>
      <Words notice={notice} app={app} />
      <div className="flex flex-wrap gap-2">
        {actions}
        <CheckAgain />
      </div>
    </section>
  )
}

/** Above every page of a suspended organization, and above the pages a restricted person can still open. */
export function AccountRestrictionBanner({ app, actions }: { app: GateApp; actions: ReactNode }) {
  const notice = useAccountRestriction()
  if (!notice) return null
  return (
    <section id={BANNER_ID} aria-label={gateCopy(notice, app).title} className="space-y-3 rounded-lg border border-destructive/40 bg-destructive/5 px-4 py-4 print:hidden">
      <p className="flex items-center gap-2 text-sm font-semibold">
        <ShieldAlert className="size-4 shrink-0 text-destructive" aria-hidden />
        {gateCopy(notice, app).title}
      </p>
      <Words notice={notice} app={app} brief />
      <div className="flex flex-wrap gap-2">
        {actions}
        <CheckAgain />
      </div>
    </section>
  )
}

/**
 * A button for something a restricted person or organization can't do. While restricted it stays in its place, turned off, and the
 * banner says why. It can still be reached by keyboard, so a screen reader hears the reason. Otherwise it's the button as given.
 */
export function BlockableButton({ children, className, asChild, onClick, ...props }: ComponentProps<typeof Button>) {
  const reason = useBlockedReason()
  if (!reason) {
    return (
      <Button className={className} asChild={asChild} onClick={onClick} {...props}>
        {children}
      </Button>
    )
  }
  // What was a link becomes a plain button with the same words.
  const words = asChild && typeof children === "object" && children !== null && "props" in children ? (children.props as { children?: ReactNode }).children : children
  return (
    <Button {...props} type="button" aria-disabled title={reason} aria-describedby={BANNER_ID} className={cn(className, "cursor-not-allowed opacity-50")} onClick={(event) => event.preventDefault()}>
      {words}
    </Button>
  )
}
