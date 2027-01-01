import { createContext, useContext, useEffect, useMemo, useRef, useState, useSyncExternalStore, type ComponentProps, type ReactNode } from "react"
import { AppState, ScrollView, View } from "react-native"
import { useSafeAreaInsets } from "react-native-safe-area-context"
import type { AccountRestrictionNotice, AccountStatusDto } from "@workspace/ops-contracts"
import { blockedReason, gateCopy, watchAccount, type AccountWatcher, type GateApp } from "@workspace/ops-contracts/account-gate"

import { Button, IconTile } from "./controls"
import { Card, Notice } from "./surfaces"
import { Text } from "./text"
import { useUi } from "./theme"
import { EDGE, GAP, type } from "./tokens"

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
  /** Null or undefined while nobody is signed in. */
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
    const app = AppState.addEventListener("change", (state) => {
      if (state === "active") next.wake()
    })
    return () => {
      app.remove()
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

/** A button for something a restricted person or organization can't do: it stays in its place, turned off. */
export function BlockableButton({ disabled, accessibilityHint, ...props }: ComponentProps<typeof Button>) {
  const reason = useBlockedReason()
  return <Button {...props} disabled={disabled || reason !== null} accessibilityHint={reason ?? accessibilityHint} />
}

/** On the screens of a suspended organization, which can still be read. */
export function AccountNotice({ app, onSupport }: { app: GateApp; onSupport: () => void }) {
  const notice = useAccountRestriction()
  const ui = useUi()
  if (!notice) return null
  const copy = gateCopy(notice, app)
  return (
    <Notice icon="slash" title={copy.title} detail={copy.who} onPress={onSupport}>
      <Text style={{ ...type.meta, color: ui.onBadSoft, marginTop: 6 }}>{`Message from Admobi: ${notice.message}`}</Text>
      <Text style={{ ...type.meta, color: ui.onBadSoft, marginTop: 6 }}>{`${copy.keeps.join(" ")} Tap to contact support.`}</Text>
    </Notice>
  )
}

/**
 * The app, or the restricted screen on top of it. The screens under it stay mounted, so the app opens where it was once the
 * restriction is lifted. `lead` comes first, for the driver's SOS button; `actions` lead to the screens that still open.
 */
export function AccountWall({ shown, app, lead, actions, children }: { shown: boolean; app: GateApp; lead?: ReactNode; actions: ReactNode; children: ReactNode }) {
  const { notice, check } = useContext(Restriction)
  const ui = useUi()
  const insets = useSafeAreaInsets()
  const [checking, setChecking] = useState(false)
  const walled = shown && notice !== null
  const copy = notice && gateCopy(notice, app)
  return (
    <View style={{ flex: 1 }}>
      <View style={{ flex: 1 }} accessibilityElementsHidden={walled} importantForAccessibility={walled ? "no-hide-descendants" : "auto"}>
        {children}
      </View>
      {walled && copy ? (
        <View accessibilityViewIsModal style={{ position: "absolute", top: 0, right: 0, bottom: 0, left: 0, backgroundColor: ui.ground }}>
          <ScrollView
            contentContainerStyle={{ flexGrow: 1, justifyContent: "center", paddingHorizontal: EDGE, paddingTop: insets.top + 24, paddingBottom: insets.bottom + 24, gap: GAP }}
          >
            {lead}
            <IconTile icon="slash" tone="bad" />
            <Text style={type.title} accessibilityRole="header">
              {copy.title}
            </Text>
            <Text style={type.body}>{copy.who}</Text>
            <Card>
              <Text style={{ ...type.meta, color: ui.muted }}>Message from Admobi</Text>
              <Text style={{ ...type.body, marginTop: 4 }}>{notice.message}</Text>
            </Card>
            {copy.keeps.map((line) => (
              <Text key={line} style={{ ...type.body, color: ui.muted }}>
                {line}
              </Text>
            ))}
            <View style={{ gap: 10 }}>
              {actions}
              <Button
                kind="text"
                label="Check again"
                loading={checking}
                onPress={() => {
                  setChecking(true)
                  void check().finally(() => setChecking(false))
                }}
              />
            </View>
          </ScrollView>
        </View>
      ) : null}
    </View>
  )
}
