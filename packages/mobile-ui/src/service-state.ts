import { checkServiceNow, onServiceState, serviceState, type ServiceState } from "@workspace/ops-contracts/service-status"
import { useSyncExternalStore } from "react"
import { Alert } from "react-native"

export const useServiceState = (): ServiceState => useSyncExternalStore(onServiceState, serviceState, serviceState)

/** What a greyed button answers. Nothing left the phone, so this can say so. */
export function sayServiceDown() {
  Alert.alert("Admobi is down right now", "Nothing was sent. Try again in a few minutes.")
  checkServiceNow()
}
