import Svg, { Path, Rect } from "react-native-svg"

/** A flashing siren, drawn for the SOS button: the shared icon set has none. `shine` is the colour behind it. */
export function SirenIcon({ width, color, shine }: { width: number; color: string; shine: string }) {
  return (
    <Svg width={width} height={(width * 34) / 36} viewBox="6 2 36 34">
      <Path
        d="M24 7V3.5M32 9.8l2.3-2.9M16 9.8l-2.3-2.9M36.6 16.9l3.6-.9M11.4 16.9l-3.6-.9"
        stroke={color}
        strokeWidth={2.8}
        strokeLinecap="round"
      />
      <Path d="M15 28v-8a9 9 0 0 1 18 0v8z" fill={color} />
      <Path d="M25 15.2a4.8 4.8 0 0 1 4 4.8v2" stroke={shine} strokeWidth={2} strokeLinecap="round" fill="none" />
      <Rect x={11} y={30} width={26} height={5.4} rx={2.7} fill={color} />
    </Svg>
  )
}
