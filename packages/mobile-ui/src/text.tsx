import { createContext, forwardRef, useContext } from "react"
import {
  StyleSheet,
  Text as NativeText,
  TextInput as NativeTextInput,
  type TextInputProps,
  type TextProps,
  type TextStyle,
} from "react-native"

import { faceOf, familyFor, type FontFace } from "./font"
import { hideInChildren, useHideAmounts } from "./private-amounts"
import { useUiContext } from "./theme"
import { DISPLAY } from "./tokens"

const ParentFace = createContext<FontFace | null>(null)

function withFont(style: TextStyle, face: FontFace | null, loaded: boolean): TextStyle {
  if (!face) return style
  if (loaded) return { ...style, fontFamily: familyFor(face), fontWeight: undefined }
  return style.fontFamily === DISPLAY ? { ...style, fontFamily: undefined } : style
}

/**
 * Drop-in for React Native's Text. Write `fontWeight` as usual (and `fontFamily: DISPLAY` for
 * headings and money); it picks the matching font file. Amounts in KES turn to dots while the person has them hidden.
 */
export const Text = forwardRef<NativeText, TextProps>(function Text({ style, children, accessibilityLabel, ...props }, ref) {
  const { hidden, hide } = useHideAmounts()
  const { colors, fontsLoaded } = useUiContext()
  const parent = useContext(ParentFace)
  const flat = StyleSheet.flatten(style) ?? {}
  const face = faceOf(flat, parent)
  // Nested text inherits its colour; only the outermost needs a default.
  const base = parent ? undefined : { color: colors.text }
  return (
    <ParentFace.Provider value={face}>
      <NativeText
        ref={ref}
        style={[base, withFont(flat, face, fontsLoaded)]}
        accessibilityLabel={accessibilityLabel && hide(accessibilityLabel)}
        {...props}
      >
        {hidden ? hideInChildren(children) : children}
      </NativeText>
    </ParentFace.Provider>
  )
})

export const TextInput = forwardRef<NativeTextInput, TextInputProps>(function TextInput(
  { style, ...props },
  ref,
) {
  const { colors, fontsLoaded } = useUiContext()
  const flat = StyleSheet.flatten(style) ?? {}
  return (
    <NativeTextInput
      ref={ref}
      placeholderTextColor={colors.faint}
      style={[{ color: colors.text }, withFont(flat, faceOf(flat, null), fontsLoaded)]}
      {...props}
    />
  )
})
