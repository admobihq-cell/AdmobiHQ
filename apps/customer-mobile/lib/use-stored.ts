import AsyncStorage from "@react-native-async-storage/async-storage"
import { useEffect, useState } from "react"

/** A small choice kept on this phone. Undefined until it has been read, null when nothing was saved. */
export function useStored(key: string | null) {
  const [stored, setStored] = useState<{ key: string; value: string | null } | null>(null)
  useEffect(() => {
    if (!key) return
    let wanted = true
    void AsyncStorage.getItem(key)
      .catch(() => null)
      // A choice made while this was still reading wins.
      .then((value) => wanted && setStored((now) => (now?.key === key ? now : { key, value })))
    return () => {
      wanted = false
    }
  }, [key])

  function save(value: string) {
    if (!key) return
    setStored({ key, value })
    void AsyncStorage.setItem(key, value).catch(() => {})
  }
  return [stored && stored.key === key ? stored.value : undefined, save] as const
}
