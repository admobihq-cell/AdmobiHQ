import { accountTourCompleted, withTourCompleted } from "@workspace/ops-contracts/tour"
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
  type RefObject,
} from "react"
import {
  AccessibilityInfo,
  BackHandler,
  ScrollView,
  View,
  useWindowDimensions,
  type StyleProp,
  type ViewStyle,
} from "react-native"
import Animated, { FadeIn } from "react-native-reanimated"
import { useSafeAreaInsets } from "react-native-safe-area-context"

import { Button } from "./controls"
import { Text } from "./text"
import { useUi } from "./theme"
import { EDGE, radii, type } from "./tokens"
import { cardEnd, chaptersFor, type Rect, type TourChapter, type TourStep } from "./tour-model"

/** Scrolls something inside a `Screen` to just under its top. `Screen` provides it. */
export type Reveal = (view: View) => void
export const RevealContext = createContext<Reveal | null>(null)

type Target = { view: RefObject<View | null>; reveal: Reveal | null }
const TargetsContext = createContext<Map<string, Target> | null>(null)

type TourValue = {
  /** The chapters this person can follow. */
  chapters: TourChapter[]
  play: (chapters: TourChapter[]) => void
}
const TourContext = createContext<TourValue>({ chapters: [], play: () => {} })
export const useTour = () => useContext(TourContext)

/**
 * Marks what a tour step points at. A plain View, so pass `style` when the child relies on its
 * parent's layout, such as `flex: 1`. Does nothing in an app without a `TourProvider`.
 */
export function TourTarget({ id, style, children }: { id: string; style?: StyleProp<ViewStyle>; children?: ReactNode }) {
  const targets = useContext(TargetsContext)
  const reveal = useContext(RevealContext)
  const view = useRef<View>(null)
  useEffect(() => {
    if (!targets) return
    const target = { view, reveal }
    targets.set(id, target)
    return () => {
      if (targets.get(id) === target) targets.delete(id)
    }
  }, [targets, id, reveal])
  // Android drops Views that only lay things out, and then there's nothing to measure.
  return (
    <View ref={view} collapsable={false} style={style}>
      {children}
    </View>
  )
}

const TICK_MS = 120
/** How long a step waits for its page to open, then for its target, before the card shows alone. */
const PAGE_MS = 6000
const TARGET_MS = 2000
/** Room for a pushed screen's header, which covers what scrolls under it. */
const HEADER = 72
/** And for a tab bar or pinned buttons at the bottom. */
const FOOTER = 80
const GUTTER = 12
/** Space between what's lit and the edge of the light. */
const HALO = 6

const sameRect = (a: Rect | null, b: Rect | null) =>
  a === b || (!!a && !!b && (["x", "y", "width", "height"] as const).every((k) => Math.abs(a[k] - b[k]) < 1))

type Run = { auto: boolean; steps: (TourStep & { chapter: string })[]; from: string }

/**
 * The guided tour: opens each step's page, dims the screen and lights up what the step describes.
 * It only points. Touches don't reach the app while it runs, so a tour can't submit or pay for
 * anything. Mount it once, around the app's navigator.
 */
export function TourProvider({
  chapters: all,
  can,
  pathname,
  open,
  autoStart,
  onAutoDone,
  children,
}: {
  chapters: TourChapter[]
  can: (permission: string) => boolean
  pathname: string
  /** Goes to a page without stacking a second copy of the tabs. */
  open: (path: string) => void
  /** True once it's known that this person hasn't seen the first tour, and they're on Home. */
  autoStart: boolean
  /** They finished or skipped the first tour. */
  onAutoDone: () => void
  children: ReactNode
}) {
  const [targets] = useState(() => new Map<string, Target>())
  const [run, setRun] = useState<Run | null>(null)
  const chapters = useMemo(() => chaptersFor(all, can), [all, can])

  const start = useCallback(
    (picked: TourChapter[], auto: boolean) => {
      const steps = picked.flatMap((c) => c.steps.map((s) => ({ ...s, chapter: c.title })))
      if (steps.length) setRun((now) => now ?? { auto, steps, from: pathname })
    },
    [pathname],
  )

  // Derived while rendering, so it starts once per time it comes due rather than on every render.
  const [wasDue, setWasDue] = useState(false)
  if (wasDue !== autoStart) {
    setWasDue(autoStart)
    if (autoStart) start(chapters.filter((c) => c.firstRun), true)
  }

  const value = useMemo(() => ({ chapters, play: (picked: TourChapter[]) => start(picked, false) }), [chapters, start])

  return (
    <TourContext.Provider value={value}>
      <TargetsContext.Provider value={targets}>
        <View
          style={{ flex: 1 }}
          accessibilityElementsHidden={!!run}
          importantForAccessibility={run ? "no-hide-descendants" : "auto"}
        >
          {children}
        </View>
        {run ? (
          <Overlay
            run={run}
            targets={targets}
            pathname={pathname}
            open={open}
            onFinish={() => {
              if (run.auto) onAutoDone()
              // Back to where they started, not wherever the last step happened to be.
              if (pathname !== run.from) open(run.from)
              setRun(null)
            }}
            onInterrupted={() => setRun(null)}
          />
        ) : null}
      </TargetsContext.Provider>
    </TourContext.Provider>
  )
}

/** Drawn over the navigator rather than in a Modal, so it shares the screens' coordinates. */
function Overlay({
  run,
  targets,
  pathname,
  open,
  onFinish,
  onInterrupted,
}: {
  run: Run
  targets: Map<string, Target>
  pathname: string
  open: (path: string) => void
  onFinish: () => void
  onInterrupted: () => void
}) {
  const ui = useUi()
  const insets = useSafeAreaInsets()
  const { height: windowHeight } = useWindowDimensions()
  const [index, setIndex] = useState(0)
  const [cardHeight, setCardHeight] = useState(240)
  const [size, setSize] = useState({ width: 0, height: windowHeight })
  /** Where the light is, and for which step. Until it's this step's, only the dimming shows. */
  const [lit, setLit] = useState<{ index: number; rect: Rect | null } | null>(null)
  const root = useRef<View>(null)

  const step = run.steps[index]!
  const last = index === run.steps.length - 1
  const shown = lit?.index === index ? lit : null
  const screen = { height: size.height, top: insets.top, bottom: insets.bottom }
  const card = cardHeight + GUTTER * 2 + HALO

  // The timer below outlives renders and always needs the latest of these.
  const latest = useRef({ pathname, open, onInterrupted, screen, card })
  useEffect(() => {
    latest.current = { pathname, open, onInterrupted, screen, card }
  })

  useEffect(() => {
    const route = step.route ?? latest.current.pathname
    if (latest.current.pathname !== route) latest.current.open(route)

    const ids = [step.target ?? []].flat()
    const startedAt = Date.now()
    let arrivedAt = 0
    let previous: Rect | null = null
    let revealed = false
    let over = false
    const show = (rect: Rect | null) =>
      setLit((now) => (now?.index === index && sameRect(now.rect, rect) ? now : { index, rect }))

    // Keeps measuring while the step is up: pages slide in, and content replaces its skeleton.
    const tick = () => {
      const onPage = latest.current.pathname === route
      if (onPage) arrivedAt ||= Date.now()
      // Something else took them away, such as a tapped notification. Leave them there.
      else if (arrivedAt) return latest.current.onInterrupted()

      const target = onPage ? ids.map((id) => targets.get(id)).find((t) => t?.view.current) : undefined
      const view = target?.view.current
      if (view && root.current) {
        root.current.measureInWindow((rootX, rootY) =>
          view.measureInWindow((x, y, width, height) => {
            if (over || !width || !height) return
            const rect = { x: x - rootX, y: y - rootY, width, height }
            const still = sameRect(rect, previous)
            previous = rect
            if (!still) return
            if (!revealed) {
              revealed = true
              const { screen: s, card: c } = latest.current
              const covered = rect.y < s.top + HEADER || rect.y + height > s.height - s.bottom - FOOTER
              if (target.reveal && (covered || !cardEnd(rect, s, c))) {
                previous = null
                return target.reveal(view)
              }
            }
            show(rect)
          }),
        )
      }
      const waited = arrivedAt ? Date.now() - arrivedAt > (ids.length ? TARGET_MS : 0) : Date.now() - startedAt > PAGE_MS
      if (waited) setLit((now) => (now?.index === index ? now : { index, rect: null }))
    }
    const timer = setInterval(tick, TICK_MS)
    return () => {
      over = true
      clearInterval(timer)
    }
  }, [step, index, targets])

  const back = useCallback(() => (index > 0 ? setIndex(index - 1) : onFinish()), [index, onFinish])
  useEffect(() => {
    const press = BackHandler.addEventListener("hardwareBackPress", () => {
      back()
      return true
    })
    return () => press.remove()
  }, [back])

  const isShown = !!shown
  useEffect(() => {
    if (isShown) AccessibilityInfo.announceForAccessibility(`${step.title}. ${step.description}`)
  }, [isShown, step])

  const rect = shown?.rect ?? null
  const left = rect ? Math.max(4, rect.x - HALO) : 0
  const top = rect ? Math.max(0, rect.y - HALO) : 0
  const right = rect ? Math.min(size.width - 4, rect.x + rect.width + HALO) : 0
  const bottom = rect ? Math.max(top, Math.min(size.height, rect.y + rect.height + HALO)) : 0
  const dim = { position: "absolute", backgroundColor: ui.scrim } as const

  const end = rect ? (cardEnd(rect, screen, card) ?? "bottom") : null
  return (
    <View
      ref={root}
      collapsable={false}
      onLayout={(e) => setSize({ width: e.nativeEvent.layout.width, height: e.nativeEvent.layout.height })}
      onStartShouldSetResponder={() => true}
      accessibilityViewIsModal
      // Not quite clear: the gesture handler lets touches through a view with no background, and
      // the calendar's drags would answer them.
      style={{ position: "absolute", top: 0, left: 0, right: 0, bottom: 0, backgroundColor: "rgba(0, 0, 0, 0.01)" }}
    >
      {rect ? (
        <>
          <View style={{ ...dim, top: 0, left: 0, right: 0, height: top }} />
          <View style={{ ...dim, top: bottom, left: 0, right: 0, bottom: 0 }} />
          <View style={{ ...dim, top, left: 0, width: left, height: bottom - top }} />
          <View style={{ ...dim, top, left: right, right: 0, height: bottom - top }} />
          <View
            style={{
              position: "absolute",
              top: top - 2,
              left: left - 2,
              width: right - left + 4,
              height: bottom - top + 4,
              borderWidth: 2,
              borderRadius: radii.pill,
              borderColor: "#FAF9F7",
            }}
          />
        </>
      ) : (
        <View style={{ ...dim, top: 0, left: 0, right: 0, bottom: 0 }} />
      )}

      {shown ? (
        <View
          pointerEvents="box-none"
          style={{
            position: "absolute",
            top: insets.top + GUTTER,
            bottom: insets.bottom + GUTTER,
            left: GUTTER,
            right: GUTTER,
            justifyContent: end === "top" ? "flex-start" : end === "bottom" ? "flex-end" : "center",
          }}
        >
          <Animated.View
            key={index}
            entering={FadeIn.duration(160)}
            onLayout={(e) => setCardHeight(e.nativeEvent.layout.height)}
            style={{
              maxHeight: "70%",
              padding: EDGE - 4,
              gap: 14,
              borderRadius: radii.sheet,
              borderWidth: 1,
              borderColor: ui.border,
              backgroundColor: ui.card,
            }}
          >
            {/* Scrolls only when large text outgrows the card. */}
            <ScrollView style={{ flexGrow: 0 }} contentContainerStyle={{ gap: 6 }} alwaysBounceVertical={false}>
              <Text style={{ ...type.meta, fontWeight: "600", color: ui.muted }}>{step.chapter}</Text>
              <Text style={type.section} accessibilityRole="header">
                {step.title}
              </Text>
              <Text style={{ ...type.body, color: ui.muted }}>{step.description}</Text>
            </ScrollView>
            <View style={{ flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 8 }}>
              <Text
                style={{ ...type.meta, color: ui.muted, marginRight: "auto" }}
                accessibilityLabel={`Step ${index + 1} of ${run.steps.length}`}
              >
                {index + 1} of {run.steps.length}
              </Text>
              {last ? null : <Button kind="text" size="medium" label="Skip" onPress={onFinish} />}
              {index > 0 ? <Button kind="secondary" size="medium" label="Back" onPress={back} /> : null}
              <Button size="medium" label={last ? "Done" : "Next"} onPress={last ? onFinish : () => setIndex(index + 1)} />
            </View>
          </Animated.View>
        </View>
      ) : null}
    </View>
  )
}

/** The slice of Clerk's user this needs, so the package doesn't depend on Clerk. */
export type TourAccount = {
  id: string
  unsafeMetadata: Record<string, unknown>
  update: (params: { unsafeMetadata: Record<string, unknown> }) => Promise<unknown>
  reload: () => Promise<{ unsafeMetadata: Record<string, unknown> }>
}

async function recordOnAccount(account: TourAccount, app: string) {
  try {
    // The phone's copy of the account can be days old, and the write replaces all of it.
    const { unsafeMetadata } = await account.reload()
    if (accountTourCompleted(unsafeMetadata, app)) return
    await account.update({ unsafeMetadata: withTourCompleted(unsafeMetadata, app, new Date().toISOString()) })
  } catch {
    // Offline: this phone remembers, and tries the account again next time the app opens.
  }
}

/** Whether this person has had the first tour: on their account, with a copy on the phone in case that write fails. */
export function useTourRecord(
  app: string,
  account: TourAccount | null | undefined,
  storage: { getItem: (key: string) => Promise<string | null>; setItem: (key: string, value: string) => Promise<void> },
): { due: boolean; markDone: () => void } {
  const [local, setLocal] = useState<{ id: string; done: boolean } | null>(null)
  const id = account?.id
  const key = `admobi.tour.${app}.${id}`

  const accountRef = useRef(account)
  useEffect(() => {
    accountRef.current = account
  })
  useEffect(() => {
    if (!id) return
    let stale = false
    void storage
      .getItem(key)
      .catch(() => null)
      .then((stored) => {
        if (stale) return
        setLocal({ id, done: stored !== null })
        const now = accountRef.current
        if (stored !== null && now && !accountTourCompleted(now.unsafeMetadata, app)) void recordOnAccount(now, app)
      })
    return () => {
      stale = true
    }
  }, [id, key, app, storage])

  return {
    due: !!account && local?.id === id && !local?.done && !accountTourCompleted(account.unsafeMetadata, app),
    markDone: () => {
      if (!account) return
      setLocal({ id: account.id, done: true })
      storage.setItem(key, "1").catch(() => {})
      void recordOnAccount(account, app)
    },
  }
}
