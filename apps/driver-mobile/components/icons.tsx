import Ionicons from "@expo/vector-icons/Ionicons"
import type { ComponentType } from "react"

export type IconProps = {
  color?: string
  size?: number
}

export type AppIcon = ComponentType<IconProps>

function ionicon(name: keyof typeof Ionicons.glyphMap): AppIcon {
  return function Icon({ color = "#000", size = 20 }: IconProps) {
    return <Ionicons name={name} color={color} size={size} />
  }
}

export const Wallet = ionicon("wallet-outline")
export const Routes = ionicon("navigate-outline")
export const Payouts = ionicon("cash-outline")
export const Deliveries = ionicon("cube-outline")
export const Settings = ionicon("cog-outline")
export const ChevronRight = ionicon("chevron-forward")
export const RefreshCcw = ionicon("refresh-outline")
export const TrendingUp = ionicon("trending-up-outline")
export const Clock = ionicon("time-outline")
export const MapPin = ionicon("location-outline")
export const PackageCheck = ionicon("checkmark-done-outline")
export const Dashboard = ionicon("speedometer-outline")
export const HelpCircle = ionicon("help-circle-outline")
export const Ellipsis = ionicon("ellipsis-horizontal-outline")
export const Megaphone = ionicon("megaphone-outline")
export const Construct = ionicon("construct-outline")
export const Car = ionicon("car-outline")
export const Send = ionicon("paper-plane-outline")
export const Person = ionicon("person-circle-outline")
export const LogOut = ionicon("log-out-outline")
export const Mail = ionicon("mail-outline")
export const Call = ionicon("call-outline")
export const Pencil = ionicon("create-outline")
export const CheckmarkCircle = ionicon("checkmark-circle")
export const LogoGoogle = ionicon("logo-google")
export const Shield = ionicon("shield-checkmark-outline")
export const Laptop = ionicon("laptop-outline")
export const Phone = ionicon("phone-portrait-outline")
export const Bell = ionicon("notifications-outline")
export const Gift = ionicon("gift-outline")
export const Warning = ionicon("warning-outline")
export const Receipt = ionicon("receipt-outline")
export const Camera = ionicon("camera-outline")
export const ChevronLeft = ionicon("chevron-back")
export const CloudUpload = ionicon("cloud-upload-outline")
export const Menu = ionicon("menu-outline")
export const X = ionicon("close")
export const Check = ionicon("checkmark")
export const Plus = ionicon("add")

// SOS / safety incidents
export const Siren = ionicon("alert-circle")
export const CarCrash = ionicon("car-sport-outline")
export const Medical = ionicon("medkit-outline")
export const Theft = ionicon("lock-open-outline")
export const Harassment = ionicon("hand-left-outline")
export const Breakdown = ionicon("build-outline")
export const Damage = ionicon("hammer-outline")
export const HelpBuoy = ionicon("help-buoy-outline")
export const Trash = ionicon("trash-outline")
export const Images = ionicon("images-outline")
