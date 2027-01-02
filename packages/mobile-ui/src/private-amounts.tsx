import { Children, createContext, useContext, useSyncExternalStore, type ReactNode } from "react"
import { HIDDEN, hideAmounts } from "@workspace/ops-contracts/private-amounts"

/** One choice for the whole app, kept on the phone: whoever hid their balance expects it hidden next time too. */
let hidden = false
let save: (hidden: boolean) => void = () => {}
const listeners = new Set<() => void>()
const subscribe = (listener: () => void) => {
  listeners.add(listener)
  return () => void listeners.delete(listener)
}

/** Called once as the app loads, before anything is drawn, so a hidden amount never flashes up. */
export function rememberHiddenAmounts(store: { read: () => boolean; write: (hidden: boolean) => void }) {
  hidden = store.read()
  save = store.write
}

export function toggleAmounts() {
  hidden = !hidden
  save(hidden)
  for (const listener of listeners) listener()
}

const Shown = createContext(false)

/** Keeps amounts readable inside: wherever somebody types or approves one, they have to see it. */
export function ShowAmounts({ children }: { children: ReactNode }) {
  return <Shown.Provider value>{children}</Shown.Provider>
}

const same = (text: string) => text
const dots = () => HIDDEN

/**
 * `Text` already hides anything written "KES 1,200". Use `hide` for the same words read out by a screen reader or
 * drawn in a chart, and `hideAll` for an amount written without its KES.
 */
export function useHideAmounts() {
  const on = useSyncExternalStore(subscribe, () => hidden, () => hidden)
  const alwaysShown = useContext(Shown)
  const isHidden = on && !alwaysShown
  return { hidden: isHidden, alwaysShown, hide: isHidden ? hideAmounts : same, hideAll: isHidden ? dots : same }
}

/** Joins words split across JSX ("KES " then a number) first, so the two are seen as one amount. */
export function hideInChildren(children: ReactNode): ReactNode {
  const parts: ReactNode[] = []
  Children.forEach(children, (child) => {
    const last = parts.length - 1
    if (typeof child !== "string" && typeof child !== "number") parts.push(child)
    else if (typeof parts[last] === "string") parts[last] += String(child)
    else parts.push(String(child))
  })
  const shown = parts.map((part) => (typeof part === "string" ? hideAmounts(part) : part))
  return shown.length === 1 ? shown[0] : Children.toArray(shown)
}
