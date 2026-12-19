"use client"

import {
  createContext,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react"
import { Button, ConfigProvider, Tour, type TourProps } from "antd"

import { useTheme } from "@workspace/ui/components/theme-provider"
import { buildAdmobiAntdTheme } from "@workspace/ui/lib/theme/antd-tour-theme"
import {
  isTourCompleted,
  markTourCompleted,
  readLocalTourCompleted,
  accountTourCompleted,
  type TourAccount,
} from "@workspace/ui/lib/tour-storage"

export type TourStep = {
  title: string
  description: string
  /** The page this step lives on. The tour opens it first, so a chapter can
   * walk a whole flow across pages. A query (`/billing?tab=statements`) opens
   * that tab. Omit to stay on the current page. Static paths only: a dynamic
   * record (one campaign's page) can't be assumed to exist. */
  route?: string
  /** CSS selector, or comma-separated fallbacks tried in order. The first
   * visible match is highlighted. If nothing
   * matches within a few seconds of the page opening (an empty list, a role that can't see the
   * button) the step still plays, centered, so the explanation isn't lost.
   * Omit for a centered step. */
  selector?: string
  placement?: NonNullable<TourProps["steps"]>[number]["placement"]
  /** "primary" fills the card with the brand color. Use it sparingly. */
  type?: "default" | "primary"
}

export type TourChapter = {
  key: string
  title: string
  /** One line for the Settings list. */
  summary: string
  /** Plays in the automatic first-run tour and heads "Start here" in
   * Settings. The rest are task chapters ("How do I…") in Settings only. */
  firstRun?: boolean
  steps: TourStep[]
}

type TourContextValue = {
  chapters: TourChapter[]
  /** True while a tour is running. Lets a shell hold back other first-load
   * prompts rather than have them fight the tour for the same attention. */
  isOpen: boolean
  /** Replay a single chapter. Never touches "has this user seen the tour". */
  replay: (key: string) => void
  /** Replay every chapter available to this user, from the top. */
  replayAll: () => void
}

const TourContext = createContext<TourContextValue | null>(null)

export function useTourReplay(): TourContextValue {
  const ctx = useContext(TourContext)
  if (!ctx) throw new Error("useTourReplay must be used within a TourProvider")
  return ctx
}

// How long a step waits for its target once its page is open, and for the
// page itself to open (a cold route can take a while to load).
const TARGET_TIMEOUT_MS = 3500
const NAVIGATION_TIMEOUT_MS = 15000

function currentHref(): string {
  return window.location.pathname + window.location.search
}

/** On the step's page: same path, and every query param the route names. */
export function onRoute(href: string, route: string): boolean {
  const here = new URL(href, "http://x")
  const want = new URL(route, "http://x")
  if (here.pathname !== want.pathname) return false
  for (const [key, value] of want.searchParams) {
    if (here.searchParams.get(key) !== value) return false
  }
  return true
}

/** Commas are fallbacks, tried in order (not document order): the first
 * selector with a visible match wins. Don't put commas inside a selector. */
function findVisible(selector: string): HTMLElement | null {
  for (const part of selector.split(",")) {
    let matches: NodeListOf<HTMLElement>
    try {
      matches = document.querySelectorAll<HTMLElement>(part.trim())
    } catch {
      continue // A typo in a chapter's selector shouldn't break the tour.
    }
    for (const el of matches) {
      if (el.getClientRects().length > 0) return el
    }
  }
  return null
}

/** The nav item that owns a path: the longest href it sits under ("/" only
 * owns "/"). Shells build `canOpen` from this plus their own permission or
 * flag rules, so the tour never sends someone to a page they can't open. */
export function navMatch<T extends { href: string }>(items: readonly T[], href: string): T | undefined {
  const path = href.split("?")[0]!
  let best: T | undefined
  for (const item of items) {
    const owns = item.href === "/" ? path === "/" : path === item.href || path.startsWith(`${item.href}/`)
    if (owns && (!best || item.href.length > best.href.length)) best = item
  }
  return best
}

const openAnything = () => true

/** The chapter cut to the pages this user can open: steps on other pages are
 * dropped, and a chapter left with no pages at all isn't offered. */
function forUser(chapter: TourChapter, canOpen: (href: string) => boolean): TourChapter | null {
  const steps = chapter.steps.filter((step) => !step.route || canOpen(step.route))
  const hadPages = chapter.steps.some((step) => step.route)
  if (steps.length === 0 || (hadPages && !steps.some((step) => step.route))) return null
  return { ...chapter, steps }
}

type FlatStep = TourStep & { chapter: string }

type Run = { mode: "auto" | "replay"; steps: FlatStep[]; returnTo: string }

function flatten(chapters: TourChapter[]): FlatStep[] {
  return chapters.flatMap((chapter) => chapter.steps.map((step) => ({ ...step, chapter: chapter.title })))
}

/**
 * Mounts once per authenticated app shell, so it survives navigation and can
 * walk a chapter across pages. Auto-plays the first-run chapters the first time
 * an account has no completion record (and, if the shell asks it to wait via
 * `autoStartReady`, not until that clears), then records completion on the
 * account. `useTourReplay()` lets Settings replay any chapter later.
 */
export function TourProvider({
  app,
  account,
  chapters: allChapters,
  navigate,
  canOpen = openAnything,
  autoStartReady = true,
  children,
}: {
  /** Namespace, one per web app: "driver", "customer", "ops". */
  app: string
  /** Clerk's `useUser().user`, or null while unauthenticated/unloaded. */
  account: TourAccount | null
  chapters: TourChapter[]
  /** router.push, so steps can open the page they describe. */
  navigate: (href: string) => void
  /** Whether this user may open a page (role permissions, platform flags).
   * Build it with `navMatch`, memoized. Defaults to everything. */
  canOpen?: (href: string) => boolean
  /** Holds back the first-run auto-open until the shell says it is clear.
   * Shells pass "on the home page" (plus "approved" for drivers), so the first
   * run never pulls someone off a page they deep-linked to, like SOS. */
  autoStartReady?: boolean
  children: ReactNode
}) {
  const { resolvedTheme } = useTheme()
  const [mounted, setMounted] = useState(false)
  const [run, setRun] = useState<Run | null>(null)
  const [current, setCurrent] = useState(0)
  // The target of the current step once it has rendered; undefined while the
  // tour is between pages (the card is hidden), null for a centered step.
  const [target, setTarget] = useState<HTMLElement | null | undefined>(undefined)

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setMounted(true)
  }, [])

  const chapters = useMemo(
    () => allChapters.map((c) => forUser(c, canOpen)).filter((c): c is TourChapter => c !== null),
    [allChapters, canOpen]
  )

  function start(mode: Run["mode"], picked: TourChapter[]) {
    const steps = flatten(picked)
    if (steps.length === 0) return
    setCurrent(0)
    setTarget(undefined)
    setRun({ mode, steps, returnTo: currentHref() })
  }

  // First run: once per account, on any browser.
  const accountId = account?.id ?? null
  useEffect(() => {
    if (!mounted || !account || !autoStartReady || run) return
    if (readLocalTourCompleted(app, account.id) && !accountTourCompleted(account.unsafeMetadata, app)) {
      // Finished on this browser before completion lived on the account: copy it up.
      void markTourCompleted(account, app)
      return
    }
    if (isTourCompleted(account, app)) return
    // eslint-disable-next-line react-hooks/set-state-in-effect
    start("auto", chapters.filter((c) => c.firstRun))
    // Keyed on the account id, not the object: Clerk hands back a new user
    // object after every update, including our own completion write.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mounted, accountId, autoStartReady])

  // Open the step's page if needed, then wait for its target to render.
  useEffect(() => {
    if (!run) return
    const step = run.steps[current]
    if (!step) return
    if (step.route && !onRoute(currentHref(), step.route)) navigate(step.route)

    let cancelled = false
    const startedAt = Date.now()
    let arrivedAt: number | null = null
    function poll() {
      if (cancelled) return
      const now = Date.now()
      const onPage = !step!.route || onRoute(currentHref(), step!.route)
      if (onPage && arrivedAt === null) arrivedAt = now
      const el = onPage && step!.selector ? findVisible(step!.selector) : null
      const timedOut =
        arrivedAt !== null ? now - arrivedAt > TARGET_TIMEOUT_MS : now - startedAt > NAVIGATION_TIMEOUT_MS
      if (el || (onPage && !step!.selector)) {
        setTarget(el)
        return
      }
      // Out of patience: show the step centered, but keep looking a while, so
      // a page still on its loading skeleton gets its highlight when it lands.
      if (timedOut) setTarget((prev) => (prev === undefined ? null : prev))
      if (now - startedAt > NAVIGATION_TIMEOUT_MS + TARGET_TIMEOUT_MS * 3) return
      window.setTimeout(poll, timedOut ? 400 : 100)
    }
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setTarget(undefined)
    poll()
    return () => {
      cancelled = true
    }
    // navigate is router.push: stable, so this reruns only on a new step.
  }, [run, current, navigate])

  function finish() {
    if (!run) return
    if (run.mode === "auto" && account) void markTourCompleted(account, app)
    // Leave people where they started (Settings, for a replay) rather than on
    // whatever page the last step happened to open.
    if (currentHref() !== run.returnTo) navigate(run.returnTo)
    setRun(null)
    setTarget(undefined)
  }

  const contextValue = useMemo<TourContextValue>(
    () => ({
      chapters,
      isOpen: run !== null,
      replay(key) {
        const chapter = chapters.find((c) => c.key === key)
        if (chapter) start("replay", [chapter])
      },
      replayAll() {
        start("replay", chapters)
      },
    }),
    [chapters, run]
  )

  const steps: TourProps["steps"] = useMemo(
    () =>
      (run?.steps ?? []).map((step, index) => ({
        title: (
          <span className="flex flex-col gap-0.5">
            <span className="text-xs font-medium opacity-70">{step.chapter}</span>
            <span>{step.title}</span>
          </span>
        ),
        description: step.description,
        placement: step.placement ?? (step.selector ? "bottom" : undefined),
        type: step.type ?? "default",
        target: index === current ? (target ?? null) : null,
      })),
    [run, current, target]
  )

  // The root class changes after this component renders (ThemeProvider applies
  // it in an effect), so re-read the palette once it has actually changed.
  const [paletteVersion, setPaletteVersion] = useState(0)
  useEffect(() => {
    const observer = new MutationObserver(() => setPaletteVersion((v) => v + 1))
    observer.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ["class"],
    })
    return () => observer.disconnect()
  }, [])

  const theme = useMemo(
    () => buildAdmobiAntdTheme(mounted ? resolvedTheme : undefined),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [mounted, resolvedTheme, paletteVersion]
  )

  return (
    <TourContext.Provider value={contextValue}>
      {children}
      <ConfigProvider theme={theme}>
        <Tour
          open={mounted && run !== null && target !== undefined}
          current={current}
          onChange={setCurrent}
          // Finish fires onClose too, so onFinish would run this twice.
          onClose={finish}
          steps={steps}
          indicatorsRender={(index, total) => (
            <span className="text-xs tabular-nums opacity-70">
              {index + 1} / {total}
            </span>
          )}
          actionsRender={(originNode, { current: index, total }) => {
            // Nothing left to skip past on the last step: "Finish" closes it.
            if (index >= total - 1) return originNode
            return (
              <div className="flex w-full items-center justify-between gap-2">
                <Button type="text" size="small" onClick={finish}>
                  Skip
                </Button>
                <div className="flex items-center gap-2">{originNode}</div>
              </div>
            )
          }}
        />
      </ConfigProvider>
    </TourContext.Provider>
  )
}
