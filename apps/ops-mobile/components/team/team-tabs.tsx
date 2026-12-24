import { Segmented } from "@workspace/mobile-ui"
import { useRouter } from "expo-router"

/** Members or Roles, as on the web console. */
export function TeamTabs({ active }: { active: "members" | "roles" }) {
  const router = useRouter()
  return (
    <Segmented
      fill
      value={active}
      onChange={(next) => {
        if (next !== active) router.replace(next === "members" ? "/(ops)/team" : "/(ops)/team/roles")
      }}
      options={[
        { value: "members", label: "Members" },
        { value: "roles", label: "Roles" },
      ]}
    />
  )
}
