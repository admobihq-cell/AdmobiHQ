import { Platform } from "react-native"
import * as WebBrowser from "expo-web-browser"

import { browserReturn } from "@/lib/browser-return"

/** Every link that opens the app passes here before the router sees it. It may not throw. */
export function redirectSystemPath({ path, initial }: { path: string; initial: boolean }): string {
  const back = browserReturn(path)
  if (!back) return path
  // Android closes the browser by itself.
  if (back.from === "payment" && Platform.OS === "ios") void Promise.resolve(WebBrowser.dismissBrowser()).catch(() => {})
  // The screen that opened the browser is still there and takes it from here. Empty means: go nowhere.
  return initial ? back.coldStart : ""
}
