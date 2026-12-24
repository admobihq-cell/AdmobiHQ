import { Card, Divided, Icon, Row, Sheet, radii, useUi, type IconName } from "@workspace/mobile-ui"
import { opsAllows, opsScreenRule } from "@workspace/ops-contracts"
import { useRouter } from "expo-router"
import { useState } from "react"
import { Pressable } from "react-native"

import { useOpsAccess } from "@/lib/ops-client"

const NEW: { route: string; label: string; icon: IconName }[] = [
  { route: "leads/new", label: "New campaign lead", icon: "volume-2" },
  { route: "fleet/new", label: "New fleet partner", icon: "truck" },
  { route: "drivers/new", label: "New driver", icon: "user" },
  { route: "finances/payout-run", label: "New payout run", icon: "credit-card" },
  { route: "waitlist/new", label: "New waitlist entry", icon: "mail" },
  { route: "media-kit/new", label: "New media kit request", icon: "file" },
  { route: "announcements/new", label: "New announcement", icon: "send" },
]

/** The add button on Overview, with whatever this person may add. */
export function FabMenu() {
  const ui = useUi()
  const router = useRouter()
  const access = useOpsAccess()
  const [open, setOpen] = useState(false)
  const items = NEW.filter((item) => opsAllows(access, opsScreenRule(item.route)))
  if (items.length === 0) return null
  return (
    <>
      <Pressable
        onPress={() => setOpen(true)}
        accessibilityRole="button"
        accessibilityLabel="Add"
        style={({ pressed }) => ({
          position: "absolute",
          right: 20,
          bottom: 16,
          width: 48,
          height: 48,
          borderRadius: radii.button,
          backgroundColor: ui.ink,
          alignItems: "center",
          justifyContent: "center",
          opacity: pressed ? 0.85 : 1,
          boxShadow: "0 4px 12px rgba(28, 26, 23, 0.24)",
        })}
      >
        <Icon name="plus" size={22} color={ui.onInk} />
      </Pressable>
      <Sheet visible={open} onClose={() => setOpen(false)} title="Add">
        <Card flush>
          <Divided inset={62}>
            {items.map((item) => (
              <Row
                key={item.route}
                icon={item.icon}
                title={item.label}
                onPress={() => {
                  setOpen(false)
                  router.push(`/(ops)/${item.route}` as never)
                }}
              />
            ))}
          </Divided>
        </Card>
      </Sheet>
    </>
  )
}
