import { useEffect } from "react"
import { Image, View } from "react-native"
import Animated, {
  Easing,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withDelay,
  withTiming,
} from "react-native-reanimated"

const WIDTH = 288
const LAMP = 3

/**
 * The screen we put on cars. "Hello, Nairobi" runs once, then "Your brand here" stops and stays.
 * Moves a whole lamp at a time, as a real one does. The lamps are drawn into the images.
 */
export function RoofSign() {
  const still = useReducedMotion()
  const x = useSharedValue(still ? -WIDTH : WIDTH)
  useEffect(() => {
    if (still) return
    const run = { duration: 2600, easing: Easing.linear }
    x.value = withDelay(
      500,
      withTiming(0, run, (done) => {
        if (done) x.value = withDelay(900, withTiming(-WIDTH, run))
      }),
    )
  }, [still, x])
  const style = useAnimatedStyle(() => ({ transform: [{ translateX: Math.round(x.value / LAMP) * LAMP }] }))
  return (
    <View style={{ width: 328, height: 116 }} accessible accessibilityRole="image" accessibilityLabel="A car roof screen that says: Your brand here">
      <Image source={require("@/assets/images/roof-sign.png")} style={{ width: 328, height: 116 }} />
      <View style={{ position: "absolute", left: 20, top: 16, width: WIDTH, height: 72, overflow: "hidden" }}>
        <Animated.Image source={require("@/assets/images/sign-messages.png")} style={[{ width: WIDTH * 2, height: 72 }, style]} />
      </View>
    </View>
  )
}
