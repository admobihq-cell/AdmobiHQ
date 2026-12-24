import { OpsMap } from "@/components/maps/ops-map"
import { usePageHeader } from "@/lib/page-header"

export default function MapScreen() {
  usePageHeader("Network map")
  return <OpsMap />
}
