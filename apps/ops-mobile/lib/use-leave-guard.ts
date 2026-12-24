import { useNavigation } from "expo-router"
import { useCallback, useEffect, useRef } from "react"
import { Alert } from "react-native"

/**
 * Going back with unsaved changes asks first. The edge swipe can't be asked, so it's off until they're
 * saved. Call the returned function just before leaving on purpose.
 */
export function useLeaveGuard(unsaved: boolean, detail = "Your changes will be lost."): () => void {
  const navigation = useNavigation()
  const leaving = useRef(false)
  useEffect(() => {
    navigation.setOptions({ gestureEnabled: !unsaved })
    if (!unsaved) return
    return navigation.addListener("beforeRemove", (event) => {
      if (leaving.current) return
      event.preventDefault()
      Alert.alert("Leave without saving?", detail, [
        { text: "Keep editing", style: "cancel" },
        {
          text: "Leave",
          style: "destructive",
          onPress: () => {
            leaving.current = true
            navigation.dispatch(event.data.action)
          },
        },
      ])
    })
  }, [navigation, unsaved, detail])
  return useCallback(() => {
    leaving.current = true
  }, [])
}
