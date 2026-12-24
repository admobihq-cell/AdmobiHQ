import { Redirect } from "expo-router"

import { DESIGN_PREVIEW } from "@/lib/env"

export default function Index() {
  return <Redirect href={DESIGN_PREVIEW ? "/(ops)/dashboard" : "/sign-in"} />
}
