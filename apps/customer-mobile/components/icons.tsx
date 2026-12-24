import Feather from "@expo/vector-icons/Feather"
import Ionicons from "@expo/vector-icons/Ionicons"
import type { ComponentType } from "react"

export type IconProps = {
  color?: string
  size?: number
}

export type AppIcon = ComponentType<IconProps>

function feather(name: keyof typeof Feather.glyphMap): AppIcon {
  return function Icon({ color = "#000", size = 20 }: IconProps) {
    return <Feather name={name} color={color} size={size} />
  }
}

/** Feather has no brand marks. */
function ionicon(name: keyof typeof Ionicons.glyphMap): AppIcon {
  return function Icon({ color = "#000", size = 20 }: IconProps) {
    return <Ionicons name={name} color={color} size={size} />
  }
}

export const Overview = feather("home")
export const Campaigns = feather("volume-2")
export const Map = feather("map")
export const Settings = feather("settings")
export const ChevronRight = feather("chevron-right")
export const ChevronLeft = feather("chevron-left")
export const List = feather("list")
export const Person = feather("user")
export const People = feather("users")
export const Bell = feather("bell")
export const Card = feather("credit-card")
export const HelpCircle = feather("help-circle")
export const Ellipsis = feather("more-horizontal")
export const Shield = feather("shield")
export const Globe = feather("globe")
export const Eye = feather("eye")
export const TrendingUp = feather("trending-up")
export const Radio = feather("activity")
export const Calendar = feather("calendar")
export const Location = feather("map-pin")
export const Add = feather("plus")
export const Time = feather("clock")
export const Megaphone = feather("volume-2")
export const Warning = feather("alert-circle")
export const Gift = feather("gift")
export const Send = feather("send")
export const Wallet = feather("credit-card")
export const EyeOff = feather("eye-off")
export const Download = feather("download")
export const RefreshCcw = feather("refresh-cw")
export const Receipt = feather("file-text")
export const TrendingDown = feather("trending-down")
export const Car = feather("truck")
export const Construct = feather("tool")
export const LifeBuoy = feather("life-buoy")
export const ChatBubble = feather("message-circle")
export const Lock = feather("lock")
export const LogOut = feather("log-out")
export const Mail = feather("mail")
export const Call = feather("phone")
export const Pencil = feather("edit-2")
export const CheckmarkCircle = feather("check-circle")
export const LogoGoogle = ionicon("logo-google")
export const Close = feather("x")
export const Checkmark = feather("check")
export const Laptop = feather("monitor")
export const Phone = feather("smartphone")
export const Trash = feather("trash-2")
export const PlayCircle = feather("play-circle")
