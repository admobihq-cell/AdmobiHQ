import { useCallback, useEffect, useImperativeHandle, useMemo, useRef, useState, type ReactNode, type Ref } from "react"
import {
  Modal,
  PanResponder,
  Platform,
  Pressable,
  RefreshControl,
  ScrollView,
  View,
  useWindowDimensions,
} from "react-native"
import Animated, {
  Easing,
  FadeIn,
  runOnJS,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withTiming,
} from "react-native-reanimated"
import { KeyboardAvoidingView, KeyboardAwareScrollView, KeyboardStickyView } from "react-native-keyboard-controller"
import { useSafeAreaInsets } from "react-native-safe-area-context"

import { Icon, IconButton, type IconName } from "./controls"
import { Text } from "./text"
import { ShowAmounts, toggleAmounts, useHideAmounts } from "./private-amounts"
import { useUi, useUiContext } from "./theme"
import { EDGE, GAP, lightUi, radii, type } from "./tokens"
import { RevealContext } from "./tour"

/** A tab's own title, with its round-the-corner actions on the right. */
export function TabHeader({ title, children }: { title: string; children?: ReactNode }) {
  const { compact } = useUiContext()
  const insets = useSafeAreaInsets()
  return (
    <View
      style={{
        flexDirection: "row",
        alignItems: "center",
        gap: 8,
        minHeight: 48,
        paddingTop: insets.top + 12,
        paddingHorizontal: EDGE,
        paddingBottom: 10,
      }}
    >
      <Text style={{ ...type.title, ...(compact ? { fontSize: 28, lineHeight: 34 } : null), flex: 1 }} accessibilityRole="header">
        {title}
      </Text>
      {children}
    </View>
  )
}

/** A pushed screen: back button, title, optional actions. */
export function StackHeader({
  title,
  onBack,
  close = false,
  children,
}: {
  title?: string
  onBack: () => void
  close?: boolean
  children?: ReactNode
}) {
  const { colors: ui, compact } = useUiContext()
  const insets = useSafeAreaInsets()
  return (
    <View
      style={{
        backgroundColor: ui.ground,
        flexDirection: "row",
        alignItems: "center",
        gap: 12,
        paddingTop: insets.top + 12,
        paddingHorizontal: EDGE,
        paddingBottom: 10,
      }}
    >
      <IconButton icon={close ? "x" : "chevron-left"} label={close ? "Close" : "Back"} onPress={onBack} />
      <Text
        style={{ ...type.section, fontSize: compact ? 20 : 22, lineHeight: compact ? 26 : 28, fontWeight: "800", flex: 1 }}
        numberOfLines={compact ? 2 : undefined}
        accessibilityRole="header"
      >
        {title ?? ""}
      </Text>
      {children}
    </View>
  )
}

/** Fixed header, scrolling body, optional pinned footer: the shape of almost every screen. */
/**
 * What a RefreshControl needs. `refreshing` is true for any refetch, but the spinner is only for one they pulled for:
 * otherwise it drops over the page whenever something loads in the background.
 */
export function usePull(refreshing: boolean, onRefresh?: () => void) {
  const [pulled, setPulled] = useState(false)
  const [wasRefreshing, setWasRefreshing] = useState(refreshing)
  if (wasRefreshing !== refreshing) {
    setWasRefreshing(refreshing)
    if (!refreshing) setPulled(false)
  }
  return {
    refreshing: pulled && refreshing,
    onRefresh: () => {
      setPulled(true)
      onRefresh?.()
    },
  }
}

export function Screen({
  header,
  footer,
  children,
  refreshing = false,
  onRefresh,
  flush = false,
  topColor,
  scrollRef,
}: {
  header?: ReactNode
  footer?: ReactNode
  children: ReactNode
  refreshing?: boolean
  onRefresh?: () => void
  /** Drops the side padding, for a body that opens with a full-width band. */
  flush?: boolean
  /** With `flush`, the band's colour: it stays behind the clock once the band has scrolled away. */
  topColor?: string
  /** Lets a tab scroll back to its top when it's tapped again. */
  scrollRef?: Ref<ScrollView>
}) {
  const ui = useUi()
  const { endRoom } = useUiContext()
  const insets = useSafeAreaInsets()

  // The body scrolls a focused field clear of the keyboard, and of the footer riding on top of it.
  const [footerHeight, setFooterHeight] = useState(0)
  const footerInset = Math.max(insets.bottom, 12)

  const pull = usePull(refreshing, onRefresh)

  // Lets the tour bring what it points at into view. The marker sits at the content's top, so the
  // distance between the two is how far to scroll, whatever the position now.
  const scroller = useRef<ScrollView>(null)
  const marker = useRef<View>(null)
  useImperativeHandle(scrollRef, () => scroller.current!)
  const reveal = useCallback(
    (view: View) =>
      marker.current?.measureInWindow((_x, start) =>
        view.measureInWindow((_vx, y) =>
          scroller.current?.scrollTo({ y: Math.max(0, y - start - (flush ? insets.top + 12 : 12)), animated: false }),
        ),
      ),
    [flush, insets.top],
  )

  return (
    <View style={{ flex: 1, backgroundColor: ui.ground }}>
      {header}
      <KeyboardAwareScrollView
        ref={scroller}
        bottomOffset={(footer ? footerHeight : 0) + 40}
        style={{ flex: 1 }}
        contentContainerStyle={{
          paddingHorizontal: flush ? 0 : EDGE,
          paddingTop: flush ? 0 : 4,
          paddingBottom: 24 + (footer ? 0 : insets.bottom + endRoom),
          gap: GAP,
        }}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
        refreshControl={
          onRefresh ? (
            <RefreshControl
              {...pull}
              tintColor={ui.muted}
              colors={[ui.ink]}
            />
          ) : undefined
        }
      >
        <View ref={marker} collapsable={false} style={{ position: "absolute", top: 0, left: 0, width: 1, height: 1 }} />
        <RevealContext.Provider value={reveal}>{children}</RevealContext.Provider>
      </KeyboardAwareScrollView>
      {topColor ? (
        <View style={{ position: "absolute", top: 0, left: 0, right: 0, height: insets.top, backgroundColor: topColor }} />
      ) : null}
      {footer ? (
        // Opened, the keyboard covers the home indicator, so the footer drops the space it kept for it.
        <KeyboardStickyView
          offset={{ opened: footerInset - 12 }}
          onLayout={(e) => setFooterHeight(e.nativeEvent.layout.height)}
        >
          <FooterBar>{footer}</FooterBar>
        </KeyboardStickyView>
      ) : null}
    </View>
  )
}

/** Terracotta header for the wallet. The only place that colour fills a surface. */
export function MoneyBand({ children }: { children: ReactNode }) {
  const ui = useUi()
  const insets = useSafeAreaInsets()
  return (
    <View
      style={{
        backgroundColor: ui.money,
        borderBottomLeftRadius: radii.sheet,
        borderBottomRightRadius: radii.sheet,
        paddingTop: insets.top + 14,
        paddingHorizontal: EDGE,
        paddingBottom: 18,
        gap: 14,
      }}
    >
      {children}
    </View>
  )
}

/** The eye. Hides or shows every amount in the app. Not drawn where amounts always show. */
export function AmountsToggle({ color, size = 20 }: { color?: string; size?: number }) {
  const ui = useUi()
  const { hidden, alwaysShown } = useHideAmounts()
  if (alwaysShown) return null
  return (
    <Pressable
      onPress={toggleAmounts}
      accessibilityRole="button"
      accessibilityLabel={hidden ? "Show amounts" : "Hide amounts"}
      hitSlop={12}
      style={({ pressed }) => ({ padding: 2, opacity: pressed ? 0.6 : 1 })}
    >
      <Icon name={hidden ? "eye-off" : "eye"} size={size} color={color ?? ui.muted} />
    </Pressable>
  )
}

/** "KES 120,000" with the unit small, and the eye that hides every amount. `null` is a dash: no figure is not zero. */
export function BigAmount({ value, onMoney = false }: { value: number | null; onMoney?: boolean }) {
  const ui = useUi()
  const { hidden, hideAll } = useHideAmounts()
  const text = value === null ? "—" : hideAll(Math.abs(value).toLocaleString("en-KE", { maximumFractionDigits: 0 }))
  const negative = value !== null && value < 0 && !hidden
  const fg = onMoney ? ui.onMoney : ui.text
  const amount = (
    <View
      accessible
      accessibilityLabel={value === null ? "Amount not available" : hidden ? "Amount hidden" : `${negative ? "minus " : ""}KES ${text}`}
      style={{ flexDirection: "row", alignItems: "baseline", justifyContent: "center", gap: 6, flexShrink: 1 }}
    >
      {value === null ? null : (
        <Text style={{ ...type.row, fontSize: 18, lineHeight: 24, color: onMoney ? ui.onMoneyMuted : ui.muted }}>
          KES
        </Text>
      )}
      <Text style={{ ...type.hero, ...(hidden ? { fontSize: 20 } : null), color: fg, flexShrink: 1 }} numberOfLines={1} adjustsFontSizeToFit>
        {negative ? `−${text}` : text}
      </Text>
    </View>
  )
  if (value === null) return amount
  return (
    <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 10 }}>
      {amount}
      <AmountsToggle color={onMoney ? ui.onMoneyMuted : ui.muted} />
    </View>
  )
}

/** Pinned actions at the bottom of a pushed screen. */
export function FooterBar({ children }: { children: ReactNode }) {
  const ui = useUi()
  const insets = useSafeAreaInsets()
  return (
    <View
      style={{
        flexDirection: "row",
        alignItems: "center",
        gap: 10,
        paddingHorizontal: EDGE,
        paddingTop: 12,
        paddingBottom: Math.max(insets.bottom, 12),
        borderTopWidth: 1,
        borderTopColor: ui.border,
        backgroundColor: ui.ground,
      }}
    >
      {children}
    </View>
  )
}

/** iOS silently drops a sheet presented while another is still being dismissed, so the next one waits. */
const SHEET_GAP_MS = 350
let lastSheetClosedAt = 0

function useSheetTurn(visible: boolean): boolean {
  const [ready, setReady] = useState(false)
  useEffect(() => {
    if (!visible) return
    const wait = Platform.OS === "ios" ? Math.max(0, lastSheetClosedAt + SHEET_GAP_MS - Date.now()) : 0
    const timer = setTimeout(() => setReady(true), wait)
    return () => {
      clearTimeout(timer)
      setReady(false)
      lastSheetClosedAt = Date.now()
    }
  }, [visible])
  return visible && ready
}

/** `showAmounts` for a sheet where money is typed or approved. */
export function Sheet({ showAmounts = false, ...props }: SheetProps & { showAmounts?: boolean }) {
  const sheet = <SheetBody {...props} />
  return showAmounts ? <ShowAmounts>{sheet}</ShowAmounts> : sheet
}

type SheetProps = Parameters<typeof SheetBody>[0]

function SheetBody({
  visible,
  onClose,
  title,
  children,
  footer,
}: {
  visible: boolean
  onClose: () => void
  title: string
  children: ReactNode
  /** Stays in view while the content scrolls. Stacks in a column, so no `flex: 1` on its buttons: that gives them no height. */
  footer?: ReactNode
}) {
  const ui = useUi()
  const insets = useSafeAreaInsets()
  const { height } = useWindowDimensions()
  const still = useReducedMotion()
  const shown = useSheetTurn(visible)

  // The handle and title drag down to close, as sheets do everywhere else on a phone. The content
  // below keeps its own scrolling, so the two never fight over a finger.
  // It slides in on the same value. Reanimated's SlideInDown aims for where the sheet was first laid out, and Android
  // makes the window taller just after, which left the sheet floating above the bottom edge.
  const drag = useSharedValue(height)
  useEffect(() => {
    drag.value = height
    if (shown) drag.value = still ? 0 : withTiming(0, { duration: 260, easing: Easing.out(Easing.cubic) })
  }, [shown, still, height, drag])
  const dragStyle = useAnimatedStyle(() => ({ transform: [{ translateY: drag.value }] }))
  const handle = useMemo(() => {
    const dismiss = () => {
      onClose()
      // A sheet may refuse, to ask about unsaved changes or because it's saving: bring it back.
      setTimeout(() => {
        drag.value = withTiming(0, { duration: 180 })
      }, 60)
    }
    return PanResponder.create({
      // From the first touch: inside a Modal, Android never asks again once the finger moves. Close, deeper, still gets its taps.
      onStartShouldSetPanResponder: () => true,
      onPanResponderMove: (_, g) => {
        drag.value = Math.max(0, g.dy)
      },
      onPanResponderRelease: (_, g) => {
        if (g.dy < 90 && g.vy < 0.6) drag.value = withTiming(0, { duration: 160 })
        else drag.value = withTiming(height, { duration: 180 }, () => runOnJS(dismiss)())
      },
      onPanResponderTerminate: () => {
        drag.value = withTiming(0, { duration: 160 })
      },
    })
  }, [drag, height, onClose])

  return (
    <Modal visible={shown} transparent animationType="none" onRequestClose={onClose} statusBarTranslucent>
      <KeyboardAvoidingView
        behavior="padding"
        style={{ flex: 1, justifyContent: "flex-end" }}
      >
        <Animated.View
          entering={FadeIn.duration(160)}
          style={{ position: "absolute", top: 0, left: 0, right: 0, bottom: 0 }}
        >
          <Pressable
            style={{ flex: 1, backgroundColor: ui.scrim }}
            onPress={onClose}
            accessibilityRole="button"
            accessibilityLabel="Close"
          />
        </Animated.View>
        <Animated.View
          entering={still ? FadeIn.duration(160) : undefined}
          accessibilityViewIsModal
          style={[
            {
              maxHeight: height * 0.9,
              // With the keyboard up there's less room: the content gives way, not the title.
              flexShrink: 1,
              borderTopLeftRadius: radii.sheet,
              borderTopRightRadius: radii.sheet,
              backgroundColor: ui.ground,
              paddingBottom: Math.max(insets.bottom, 16),
            },
            dragStyle,
          ]}
        >
          {/* Not collapsable, or Android merges this view away and its touches with it. */}
          <View {...handle.panHandlers} collapsable={false} style={{ paddingTop: 10 }}>
            <View style={{ alignSelf: "center", width: 40, height: 5, borderRadius: 3, backgroundColor: ui.track }} />
            <View
              style={{
                flexDirection: "row",
                alignItems: "center",
                gap: 12,
                paddingHorizontal: EDGE,
                paddingTop: 12,
                paddingBottom: 8,
              }}
            >
              <Text style={{ ...type.heading, flex: 1 }} accessibilityRole="header">
                {title}
              </Text>
              <IconButton icon="x" label="Close" size={44} onPress={onClose} />
            </View>
          </View>
          <ScrollView
            style={{ flexGrow: 0 }}
            contentContainerStyle={{ paddingHorizontal: EDGE, paddingTop: 4, paddingBottom: 12, gap: 12 }}
            keyboardShouldPersistTaps="handled"
          >
            {children}
          </ScrollView>
          {footer ? <View style={{ paddingHorizontal: EDGE, paddingTop: 4, gap: 4 }}>{footer}</View> : null}
        </Animated.View>
      </KeyboardAvoidingView>
    </Modal>
  )
}

export type TabItem = {
  key: string
  label: string
  icon: IconName
  active: boolean
  onPress: () => void
  /** Red when it's waiting on this person, ink when it's only a count. */
  badge?: { count: number; urgent?: boolean }
}

/** Solid rather than blurred: a blur needs a native module none of the apps ship. */
export function TabBar({ items }: { items: TabItem[] }) {
  const { colors: ui, compact } = useUiContext()
  const insets = useSafeAreaInsets()
  return (
    <View
      accessibilityRole="tablist"
      style={{
        flexDirection: "row",
        paddingHorizontal: compact ? 8 : 12,
        paddingTop: compact ? 0 : 8,
        paddingBottom: Math.max(insets.bottom, 10),
        backgroundColor: ui.ground,
        borderTopWidth: 1,
        borderTopColor: ui.border,
      }}
    >
      {items.map((item) => (
        <Pressable
          key={item.key}
          onPress={item.onPress}
          accessibilityRole="tab"
          accessibilityLabel={item.badge?.count ? `${item.label}, ${item.badge.count} waiting` : item.label}
          accessibilityState={{ selected: item.active }}
          style={{ flex: 1, alignItems: "center", gap: compact ? 2 : 4 }}
        >
          {compact ? (
            <View style={{ width: 24, height: 3, marginBottom: 5, borderRadius: 2, backgroundColor: item.active ? ui.ink : "transparent" }} />
          ) : null}
          <View
            // Drawn afresh on each change: Android squares the corners when only the colour changes.
            key={item.active ? "on" : "off"}
            style={{
              width: 56,
              height: compact ? 24 : 30,
              borderRadius: radii.tile,
              alignItems: "center",
              justifyContent: "center",
              backgroundColor: item.active && !compact ? ui.ink : "transparent",
            }}
          >
            <Icon name={item.icon} size={compact ? 22 : 20} color={!item.active ? ui.muted : compact ? ui.text : ui.onInk} />
            {item.badge && item.badge.count > 0 ? (
              <View
                style={{
                  position: "absolute",
                  top: -3,
                  left: 34,
                  minWidth: 18,
                  height: 18,
                  paddingHorizontal: 4,
                  borderRadius: radii.pill,
                  alignItems: "center",
                  justifyContent: "center",
                  backgroundColor: item.badge.urgent ? lightUi.bad : ui.ink,
                }}
              >
                <Text style={{ ...type.small, fontSize: 11, lineHeight: 14, fontWeight: "700", color: item.badge.urgent ? "#FFFFFF" : ui.onInk }}>
                  {item.badge.count > 99 ? "99+" : item.badge.count}
                </Text>
              </View>
            ) : null}
          </View>
          <Text
            numberOfLines={1}
            style={{ ...type.small, fontWeight: item.active ? "700" : "600", color: item.active ? ui.text : ui.muted }}
          >
            {item.label}
          </Text>
        </Pressable>
      ))}
    </View>
  )
}
