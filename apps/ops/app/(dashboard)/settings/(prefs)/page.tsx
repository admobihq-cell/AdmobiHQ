import { redirect } from "next/navigation"

import { getOpsAccess } from "@/lib/auth"
import { visibleSettingsItems } from "@/lib/settings-navigation"

/** Opens the first page this person may see. Product tour is open to everyone, so there always is one. */
export default async function SettingsIndexPage() {
  const access = await getOpsAccess()
  if (access.status !== "authorized") redirect("/")
  redirect(visibleSettingsItems(access.role, access.permissions)[0]?.href ?? "/overview")
}
