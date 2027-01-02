import { Button, LoadError, Notice, useServiceState } from "@workspace/mobile-ui"
import { View } from "react-native"

/** Something failed: what went wrong, and a way to try again or clear it. */
export function ApiErrorBanner({ message, onDismiss, onRetry }: { message: string; onDismiss?: () => void; onRetry?: () => void }) {
  const service = useServiceState()
  if (onRetry && service !== "up") return <LoadError message={message} onRetry={onRetry} />
  return (
    <View accessibilityRole="alert" accessibilityLiveRegion="polite" style={{ gap: 6 }}>
      <Notice title={message} />
      {onRetry || onDismiss ? (
        <View style={{ flexDirection: "row", gap: 8 }}>
          {onRetry ? <Button size="medium" kind="secondary" label="Try again" onPress={onRetry} /> : null}
          {onDismiss ? <Button size="medium" kind="text" label="Dismiss" onPress={onDismiss} /> : null}
        </View>
      ) : null}
    </View>
  )
}
