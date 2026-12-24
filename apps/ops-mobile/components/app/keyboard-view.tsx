import { useRef, useState, type ReactNode } from "react"
import { View, type StyleProp, type ViewStyle } from "react-native"
import { KeyboardAvoidingView } from "react-native-keyboard-controller"

/**
 * Shrinks a screen by exactly what the keyboard covers, so a pinned footer or reply box stays above
 * it. Keyboard positions count from the top of the window, and what sits above a screen (app bar,
 * header, notch) differs by phone, so its real position is measured rather than guessed.
 */
export function KeyboardView({ children, style }: { children: ReactNode; style?: StyleProp<ViewStyle> }) {
  const root = useRef<View>(null)
  const [top, setTop] = useState(0)
  return (
    <View
      ref={root}
      style={[{ flex: 1 }, style]}
      onLayout={() => root.current?.measureInWindow((_x, y) => setTop(y))}
    >
      <KeyboardAvoidingView behavior="padding" keyboardVerticalOffset={top} style={{ flex: 1 }}>
        {children}
      </KeyboardAvoidingView>
    </View>
  )
}
