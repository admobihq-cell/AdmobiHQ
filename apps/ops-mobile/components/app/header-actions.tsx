import { IconButton, Text, TourTarget, type as typeScale, useUi } from "@workspace/mobile-ui"
import { Image } from "expo-image"
import { useRouter } from "expo-router"
import { Pressable, View } from "react-native"

import { useNeedsYou } from "@/lib/use-needs-you"
import { useStaff } from "@/lib/use-staff"

/** A person's picture, or their initials on ink. Circles are for people only. */
export function Avatar({ initials, imageUrl, size = 36, soft = false }: { initials: string; imageUrl?: string | null; size?: number; soft?: boolean }) {
  const ui = useUi()
  if (imageUrl) return <Image source={{ uri: imageUrl }} style={{ width: size, height: size, borderRadius: size / 2, flexShrink: 0 }} />
  return (
    <View
      style={{
        width: size,
        height: size,
        borderRadius: size / 2,
        flexShrink: 0,
        alignItems: "center",
        justifyContent: "center",
        backgroundColor: soft ? ui.fill : ui.ink,
      }}
    >
      <Text style={{ ...typeScale.label, fontSize: Math.round(size * 0.36), fontWeight: "700", color: soft ? ui.text : ui.onInk }}>
        {initials}
      </Text>
    </View>
  )
}

/** "Amina Wanjiku" to "AW". */
export const initialsOf = (name: string | null | undefined) =>
  (name ?? "")
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((part) => part.charAt(0).toUpperCase())
    .join("") || "?"

/** Search, the bell and the person's initials, on the right of every tab. */
export function HeaderActions({ tab }: { tab: string }) {
  const router = useRouter()
  const { initials, imageUrl } = useStaff()
  const waiting = useNeedsYou().total
  return (
    // Named for its tab, because every tab keeps its own copy.
    <TourTarget id={`${tab}-actions`} style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
      <IconButton icon="search" label="Search" onPress={() => router.push("/(ops)/search" as never)} />
      <IconButton icon="bell" label="Needs you" badge={waiting} onPress={() => router.push("/(ops)/notifications")} />
      <Pressable
        onPress={() => router.push("/(ops)/profile")}
        accessibilityRole="button"
        accessibilityLabel="Your account"
        hitSlop={4}
        style={({ pressed }) => ({ opacity: pressed ? 0.8 : 1 })}
      >
        <Avatar initials={initials} imageUrl={imageUrl} />
      </Pressable>
    </TourTarget>
  )
}
