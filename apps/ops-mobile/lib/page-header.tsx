import { useNavigation } from "expo-router"
import { useLayoutEffect } from "react"

/** Titles the header of the tab or pushed screen this is called from. */
export function usePageHeader(title: string) {
  const navigation = useNavigation()
  useLayoutEffect(() => {
    navigation.setOptions({ title })
  }, [navigation, title])
}
