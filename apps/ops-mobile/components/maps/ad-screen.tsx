import { Text } from "@workspace/mobile-ui"
import type { AdId, DemoAd } from "@workspace/geo/demo-fleet"
import { Image } from "expo-image"
import { useState } from "react"
import { View } from "react-native"
import Svg, { Polygon } from "react-native-svg"

/** One frame of each clip the website plays: the app has no video player built in. */
const STILLS: Record<AdId, number> = {
  "safari-cola": require("@/assets/demo-fleet/safari-cola.jpg"),
  "pesa-mint": require("@/assets/demo-fleet/pesa-mint.jpg"),
  "nairobi-nights": require("@/assets/demo-fleet/nairobi-nights.jpg"),
  "soko-fresh": require("@/assets/demo-fleet/soko-fresh.jpg"),
  "kahawa-house": require("@/assets/demo-fleet/kahawa-house.jpg"),
  "mtaa-kicks": require("@/assets/demo-fleet/mtaa-kicks.jpg"),
  "savanna-air": require("@/assets/demo-fleet/savanna-air.jpg"),
  "chakula-express": require("@/assets/demo-fleet/chakula-express.jpg"),
  "kasi-5g": require("@/assets/demo-fleet/kasi-5g.jpg"),
  fit254: require("@/assets/demo-fleet/fit254.jpg"),
  "tatu-heights": require("@/assets/demo-fleet/tatu-heights.jpg"),
}

const FILL = { position: "absolute", top: 0, right: 0, bottom: 0, left: 0 } as const

/** What a vehicle's screen shows: 3:1 on a taxi, square on a bike box. */
export function AdScreen({
  ad,
  shape,
  frozen = false,
}: {
  /** null: nothing booked right now */
  ad: DemoAd | null
  shape: "taxi" | "bike"
  /** Offline: the last frame, dimmed */
  frozen?: boolean
}) {
  const [width, setWidth] = useState(0)
  const taxi = shape === "taxi"
  /** Sizes are hundredths of the screen's width, as on the website. */
  const w = (hundredths: number) => (width * hundredths) / 100
  const words = { allowFontScaling: false }

  return (
    <View
      accessible
      accessibilityRole="image"
      accessibilityLabel={
        ad ? `${frozen ? "No signal. Last ad: " : "On screen: "}${ad.brand}. ${ad.tagline}` : "Standby, no ad booked"
      }
      onLayout={(e) => setWidth(e.nativeEvent.layout.width)}
      style={{
        width: taxi ? "100%" : 168,
        alignSelf: "center",
        aspectRatio: taxi ? 3 : 1,
        borderRadius: 4,
        overflow: "hidden",
        backgroundColor: "#07080A",
      }}
    >
      {ad && width > 0 ? (
        <>
          <Image
            source={STILLS[ad.id]}
            contentFit="cover"
            transition={200}
            style={taxi ? { ...FILL, left: "28%" } : FILL}
          />
          <View
            style={
              taxi
                ? { ...FILL, right: undefined, width: "42%", justifyContent: "center", paddingLeft: w(3.2), paddingRight: w(8.5), gap: w(1.2) }
                : { ...FILL, top: undefined, paddingHorizontal: w(6), paddingTop: w(12), paddingBottom: w(6), gap: w(2) }
            }
          >
            <Svg style={FILL} width="100%" height="100%" viewBox="0 0 100 100" preserveAspectRatio="none">
              <Polygon points={taxi ? "0,0 100,0 84,100 0,100" : "0,18 100,0 100,100 0,100"} fill={ad.color} />
            </Svg>
            <Text
              {...words}
              style={{ color: ad.ink, fontSize: w(taxi ? 5.2 : 10), lineHeight: w(taxi ? 5.4 : 10.4), fontWeight: "800", textTransform: "uppercase" }}
            >
              {ad.brand}
            </Text>
            <Text {...words} style={{ color: ad.ink, fontSize: w(taxi ? 2.8 : 6), lineHeight: w(taxi ? 3.5 : 7.5), fontWeight: "500" }}>
              {ad.tagline}
            </Text>
          </View>
          {taxi ? (
            <View
              style={{ position: "absolute", right: w(2), bottom: w(2.4), borderRadius: 2, paddingHorizontal: w(1.2), paddingVertical: w(0.5), backgroundColor: ad.color }}
            >
              <Text {...words} style={{ color: ad.ink, fontSize: w(2.6), lineHeight: w(3.4), fontWeight: "600" }}>
                {ad.cta}
              </Text>
            </View>
          ) : null}
        </>
      ) : null}
      {!ad || frozen ? (
        <View style={{ ...FILL, alignItems: "center", justifyContent: "center", backgroundColor: "rgba(0,0,0,0.55)" }}>
          <View style={{ borderRadius: 4, paddingHorizontal: 8, paddingVertical: 3, backgroundColor: "rgba(0,0,0,0.85)" }}>
            <Text {...words} style={{ color: "#FFFFFF", fontSize: 13, lineHeight: 18, fontWeight: "600" }}>
              {frozen ? "No signal, last frame" : "Standby, no ad booked"}
            </Text>
          </View>
        </View>
      ) : null}
    </View>
  )
}
