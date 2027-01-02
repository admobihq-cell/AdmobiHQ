import { ActivityIndicator, Pressable } from "react-native"
import { Text, radii, type, useUi } from "@workspace/mobile-ui"
import Svg, { Path } from "react-native-svg"

type GoogleButtonProps = {
  label: string
  onPress: () => void
  disabled?: boolean
  loading?: boolean
}

/** Google's brand "G" mark is fixed multi-color regardless of app theme —
 * a single-tint icon here is what made the button read as colorless. */
function GoogleLogo({ size = 18 }: { size?: number }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 18 18">
      <Path
        fill="#4285F4"
        d="M17.64 9.2c0-.637-.057-1.251-.164-1.84H9v3.481h4.844c-.209 1.125-.843 2.078-1.796 2.717v2.258h2.908c1.702-1.567 2.684-3.874 2.684-6.615z"
      />
      <Path
        fill="#34A853"
        d="M9 18c2.43 0 4.467-.806 5.956-2.18l-2.908-2.259c-.806.54-1.837.86-3.048.86-2.344 0-4.328-1.584-5.036-3.711H.957v2.332C2.438 15.983 5.482 18 9 18z"
      />
      <Path
        fill="#FBBC05"
        d="M3.964 10.71A5.41 5.41 0 013.682 9c0-.593.102-1.17.282-1.71V4.958H.957A8.996 8.996 0 000 9c0 1.452.348 2.827.957 4.042l3.007-2.332z"
      />
      <Path
        fill="#EA4335"
        d="M9 3.58c1.321 0 2.508.454 3.44 1.345l2.582-2.58C13.463.891 11.426 0 9 0 5.482 0 2.438 2.017.957 4.958L3.964 7.29C4.672 5.163 6.656 3.58 9 3.58z"
      />
    </Svg>
  )
}

export function GoogleButton({ label, onPress, disabled, loading }: GoogleButtonProps) {
  const ui = useUi()
  return (
    <Pressable
      disabled={disabled || loading}
      onPress={onPress}
      accessibilityRole="button"
      accessibilityState={{ disabled: !!(disabled || loading), busy: !!loading }}
      style={({ pressed }) => ({
        flexDirection: "row",
        alignItems: "center",
        justifyContent: "center",
        gap: 10,
        minHeight: 56,
        borderWidth: 1.5,
        borderColor: ui.ink,
        borderRadius: radii.button,
        backgroundColor: ui.card,
        opacity: disabled ? 0.45 : pressed ? 0.85 : 1,
      })}
    >
      {loading ? <ActivityIndicator size="small" color={ui.ink} /> : <GoogleLogo size={18} />}
      <Text style={{ ...type.row, fontSize: 16 }}>{label}</Text>
    </Pressable>
  )
}
