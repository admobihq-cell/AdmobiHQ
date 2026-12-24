import {
  Button,
  Card,
  CardHeader,
  Divided,
  EDGE,
  GAP,
  Icon,
  IconButton,
  InfoRow,
  Pill,
  ProgressBar,
  Row,
  Segmented,
  Text,
  type,
  useUi,
  type IconName,
  type Tone,
} from "@workspace/mobile-ui"
import {
  ADS,
  CORRIDOR_NAMES,
  SLOT_SECONDS,
  VEHICLES,
  ZONE_IDS,
  alertsAt,
  brightnessAt,
  corridorCounts,
  fleetCounts,
  formatCountdown,
  formatHeading,
  liveUntil,
  nextAiring,
  opsDayStart,
  panelTempAt,
  plateSlug,
  playAt,
  playLog,
  poseAt,
  screensShowing,
  speedAt,
  tallyToday,
  targetZones,
  zoneAt,
  zoneName,
  zoneRotation,
  type AdId,
  type DemoVehicle,
  type FleetAlert,
  type Play,
  type VehicleStatus,
} from "@workspace/geo/demo-fleet"
import { zoneForMarket } from "@workspace/ops-contracts"
import * as Clipboard from "expo-clipboard"
import { useEffect, useState, type ReactNode } from "react"
import { Pressable, View } from "react-native"

import { AdScreen } from "@/components/maps/ad-screen"
import { useNow } from "@/components/maps/use-now"
import { OPS_SITE_URL } from "@/lib/site-urls"

const STATUS: Record<VehicleStatus, { label: string; tone: Tone }> = {
  active: { label: "Live", tone: "good" },
  idle: { label: "Standby", tone: "neutral" },
  offline: { label: "Offline", tone: "bad" },
}
const COUNTS = fleetCounts()
const CORRIDORS = corridorCounts()
const BUSIEST = Math.max(...CORRIDORS.map((c) => c.vehicles))
const kindName = (v: DemoVehicle) => (v.kind === "taxi" ? "Taxi-top" : "Delivery bike")
/** Nairobi is three hours ahead of UTC all year. */
const clockTime = (seconds: number) => new Date((seconds + 3 * 3600) * 1000).toISOString().slice(11, 19)
const count = (n: number) => n.toLocaleString("en-KE")

const ALERT_ICON: Record<FleetAlert["kind"], IconName> = {
  offline: "wifi-off",
  heat: "thermometer",
  signal: "radio",
  firmware: "arrow-up-circle",
}

export type PanelTab = "vehicles" | "campaigns"

/** The list under the map: what needs attention, where the fleet is, and what every screen shows. */
export function FleetOverview({
  tab,
  onTab,
  onSelect,
  onExpand,
  onPickCampaign,
}: {
  tab: PanelTab
  onTab: (tab: PanelTab) => void
  onSelect: (id: string) => void
  onExpand: (id: string) => void
  onPickCampaign: (id: AdId) => void
}) {
  return (
    <Stack>
      <View style={{ flexDirection: "row", gap: 6, flexWrap: "wrap" }}>
        <Pill tone="good" label={`${COUNTS.active} active`} />
        <Pill label={`${COUNTS.idle} idle`} />
        <Pill tone="bad" label={`${COUNTS.offline} offline`} />
      </View>
      <Segmented
        fill
        value={tab}
        onChange={onTab}
        options={[
          { value: "vehicles", label: "Vehicles" },
          { value: "campaigns", label: "Campaigns" },
        ]}
      />
      {tab === "vehicles" ? (
        <VehicleLists onSelect={onSelect} onExpand={onExpand} />
      ) : (
        <CampaignList onPick={onPickCampaign} />
      )}
      <Simulated />
    </Stack>
  )
}

function VehicleLists({ onSelect, onExpand }: { onSelect: (id: string) => void; onExpand: (id: string) => void }) {
  const ui = useUi()
  const t = useNow(1)
  const alerts = alertsAt(t)
  return (
    <>
      {alerts.length > 0 ? (
        <Card flush>
          <CardHeader title="Needs attention" detail={String(alerts.length)} />
          <Divided>
            {alerts.map((a) => (
              <Row
                key={`${a.vehicle.id}-${a.kind}`}
                icon={ALERT_ICON[a.kind]}
                tone={a.kind === "offline" || a.kind === "heat" ? "bad" : "neutral"}
                title={`${a.title}, ${a.vehicle.plate}`}
                detail={a.detail}
                onPress={() => onExpand(a.vehicle.id)}
              />
            ))}
          </Divided>
        </Card>
      ) : null}

      <Card>
        <Text style={type.card} accessibilityRole="header">
          Active vehicles by road
        </Text>
        {CORRIDORS.map((c) => (
          <View key={c.id} style={{ gap: 5 }}>
            <View style={{ flexDirection: "row", justifyContent: "space-between", gap: 12 }}>
              <Text style={type.label}>{c.name}</Text>
              <Text style={{ ...type.meta, color: ui.muted }}>
                {c.vehicles} {c.vehicles === 1 ? "vehicle" : "vehicles"}
              </Text>
            </View>
            <ProgressBar tone="neutral" fraction={c.vehicles / BUSIEST} />
          </View>
        ))}
      </Card>

      <Card flush>
        <CardHeader title="On screen now" />
        <Divided>
          {VEHICLES.map((v) => {
            const play = v.status === "active" ? playAt(v, t) : null
            return (
              <Row
                key={v.id}
                tile={<Swatch color={play?.ad.color ?? null} />}
                title={play ? play.ad.brand : STATUS[v.status].label}
                detail={`${v.plate}, ${zoneAt(poseAt(v, t).position).name}`}
                onPress={() => onSelect(v.id)}
              />
            )
          })}
        </Divided>
      </Card>
    </>
  )
}

const SLICE_SECONDS = 1800
let countedTo = 0

/**
 * Today's plays, brought up to date once a minute. The first count of an evening walks the whole
 * day, long enough to freeze a phone, so it's done half an hour at a time.
 */
function useTallyToday() {
  const minute = useNow(60)
  const [tally, setTally] = useState(() => tallyToday(countFrom(minute)))
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>
    const step = () => {
      countedTo = Math.min(minute, countFrom(minute) + SLICE_SECONDS)
      setTally(tallyToday(countedTo))
      if (countedTo < minute) timer = setTimeout(step, 0)
    }
    step()
    return () => clearTimeout(timer)
  }, [minute])
  return tally
}

const countFrom = (now: number) => Math.min(now, Math.max(opsDayStart(now), countedTo))

function CampaignList({ onPick }: { onPick: (id: AdId) => void }) {
  const t = useNow(1)
  const tally = useTallyToday()
  const ads = Object.values(ADS).sort((a, b) => tally[b.id].plays - tally[a.id].plays)
  return (
    <Card flush>
      <CardHeader title="Playing today" />
      <Divided>
        {ads.map((ad) => {
          const live = screensShowing(ad.id, t).length
          return (
            <Row
              key={ad.id}
              tile={<Swatch color={ad.color} />}
              title={ad.brand}
              detail={`${ad.campaign}, ${live > 0 ? `${live} on screen` : "between spots"}`}
              value={`${count(tally[ad.id].plays)} ${tally[ad.id].plays === 1 ? "play" : "plays"}`}
              onPress={() => onPick(ad.id)}
            />
          )
        })}
      </Divided>
    </Card>
  )
}

export function CampaignDetails({
  adId,
  onBack,
  onPickVehicle,
}: {
  adId: AdId
  onBack: () => void
  onPickVehicle: (id: string) => void
}) {
  const ui = useUi()
  const t = useNow(1)
  const tally = useTallyToday()[adId]
  const ad = ADS[adId]
  const live = screensShowing(adId, t)
  const next = live.length === 0 ? nextAiring(adId, t) : null
  const zones = targetZones(adId)
  return (
    <Stack>
      <BackRow label="All campaigns" onBack={onBack} query={`campaign=${adId}`} />
      <View style={{ gap: 2 }}>
        <Text style={type.section} accessibilityRole="header">
          {ad.brand}
        </Text>
        <Text style={{ ...type.meta, color: ui.muted }}>{`${ad.campaign}, ${ad.advertiser}`}</Text>
      </View>
      <AdScreen ad={ad} shape="taxi" />
      <Card>
        <View style={{ flexDirection: "row" }}>
          <Stat label="On screen" value={String(live.length)} />
          <Stat label="Plays today" value={count(tally.plays)} />
          <Stat label="Est. views" value={count(tally.views)} />
        </View>
        <Text style={{ ...type.meta, color: ui.muted }}>
          Plays count since 06:00. Views are illustrative: plays times typical traffic in each area.
        </Text>
      </Card>
      <Card>
        <Text style={type.card} accessibilityRole="header">
          Booked areas
        </Text>
        <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6 }}>
          {ZONE_IDS.filter((z) => zones.includes(z)).map((z) => (
            <View
              key={z}
              style={{ borderWidth: 1, borderColor: `${ad.color}66`, backgroundColor: `${ad.color}14`, borderRadius: 6, paddingHorizontal: 8, paddingVertical: 4 }}
            >
              <Text style={type.small}>{z === "network" ? zoneName(z) : `${z}, ${zoneForMarket(z).id}`}</Text>
            </View>
          ))}
        </View>
      </Card>
      <Card flush>
        <CardHeader title="On screen now" />
        {live.length > 0 ? (
          <Divided>
            {live.map((v) => (
              <Row
                key={v.id}
                tile={<Swatch color={ad.color} />}
                title={v.plate}
                detail={`${kindName(v)}, ${zoneAt(poseAt(v, t).position).name}`}
                onPress={() => onPickVehicle(v.id)}
              />
            ))}
          </Divided>
        ) : (
          <Text style={{ ...type.body, color: ui.muted, paddingHorizontal: 14, paddingBottom: 14 }}>
            {next
              ? `Between spots. Next on ${next.vehicle.plate} in ${formatCountdown(next.at - t)}.`
              : "Nothing in the next two minutes."}
          </Text>
        )}
      </Card>
      <Simulated />
    </Stack>
  )
}

/** The website's popup: enough to know the vehicle, with the map still in view. */
export function VehicleCard({ vehicle: v, onExpand, onClose }: { vehicle: DemoVehicle; onExpand: () => void; onClose: () => void }) {
  const t = useNow(1)
  const offline = v.status === "offline"
  const zone = zoneAt(poseAt(v, t).position)
  return (
    <Stack>
      <NowPlaying vehicle={v} t={t} action={<IconButton icon="x" label="Close" onPress={onClose} />} />
      <Card flush>
        <Divided>
          <InfoRow label="Vehicle" value={`${v.plate}, ${kindName(v).toLowerCase()}`} />
          <InfoRow label="Screen" value={v.serial} />
          <InfoRow label="Area" value={zone.name} />
          <InfoRow label="Speed" value={offline ? "Not known" : `${speedAt(v, t)} km/h`} />
        </Divided>
      </Card>
      <Button label="Open details" kind="secondary" onPress={onExpand} />
    </Stack>
  )
}

export function VehicleDetails({
  vehicle: v,
  following,
  onFollow,
  onBack,
  backLabel,
}: {
  vehicle: DemoVehicle
  following: boolean
  onFollow: () => void
  onBack: () => void
  backLabel: string
}) {
  const ui = useUi()
  const t = useNow(1)
  const offline = v.status === "offline"
  const active = v.status === "active"
  const play = v.status === "idle" ? null : playAt(v, liveUntil(v, t))
  const { position, heading } = poseAt(v, t)
  const zone = zoneAt(position)
  const rotation = zoneRotation(zone.id)
  return (
    <Stack>
      <BackRow label={backLabel} onBack={onBack} query={`vehicle=${plateSlug(v)}`} />
      <View style={{ gap: 2 }}>
        <Text style={type.section} accessibilityRole="header">
          {v.plate}
        </Text>
        <Text style={{ ...type.meta, color: ui.muted }}>{`${kindName(v)}, ${v.serial}, ${v.partner}`}</Text>
      </View>
      <NowPlaying vehicle={v} t={t} />
      <Text style={{ ...type.meta, color: ui.muted }}>
        {v.kind === "taxi"
          ? "Taxi-top, double-sided, 960×320 mm. Both faces show the same ad."
          : "Bike box, three faces, 320×320 mm. All faces show the same ad."}
      </Text>
      {active ? (
        <Button
          kind="secondary"
          icon="crosshair"
          label={following ? "Following on the map" : "Follow on the map"}
          onPress={onFollow}
        />
      ) : null}

      <Section title="Location">
        <InfoRow label="Area" value={zone.name} />
        <InfoRow label="Road" value={CORRIDOR_NAMES[v.corridor]} />
        <InfoRow label="Speed" value={offline ? "Not known" : `${speedAt(v, t)} km/h`} />
        <InfoRow label="Heading" value={active ? formatHeading(heading) : "Stationary"} />
        <InfoRow label="Position" value={`${position[1].toFixed(5)}, ${position[0].toFixed(5)}`} />
      </Section>

      <Section title={offline ? "Play log before signal loss" : "Play log"}>
        {playLog(v, t, 8).map((p) => (
          <AdLine key={p.start} ad={p.ad} lead={clockTime(p.start)} trail={p.zone.name} />
        ))}
      </Section>

      <Section title={zone.id === "network" ? "Run-of-network rotation" : `Booked in ${zone.name}`}>
        {rotation.map((ad) => {
          const current = !offline && play?.ad.id === ad.id
          return (
            <AdLine
              key={ad.id}
              ad={ad}
              strong={current}
              trail={current ? "On screen" : `${Math.round(100 / rotation.length)}% share`}
            />
          )
        })}
      </Section>

      <Section title="Screen health">
        <InfoRow label="Brightness" value={offline ? "Not known" : `${v.status === "idle" ? 30 : brightnessAt(t)}%, automatic`} />
        <InfoRow label="Panel temperature" value={offline ? "Not known" : `${panelTempAt(v, t)}°C`} />
        <InfoRow label="Signal" value={offline ? "No signal" : <SignalBars bars={v.signal} />} tone={offline ? "bad" : undefined} />
        <InfoRow label="Firmware" value={v.firmware} />
        <InfoRow label="Last heartbeat" value={offline ? `${v.minutesAgo} min ago` : `${1 + (Math.floor(t) % 3)}s ago`} />
      </Section>

      <Section title="Vehicle">
        <InfoRow label="Plate" value={v.plate} />
        <InfoRow label="Screen serial" value={v.serial} />
        <InfoRow label="Driver" value={v.driver} />
        <InfoRow label="Fleet partner" value={v.partner} />
      </Section>
      <Simulated />
    </Stack>
  )
}

function NowPlaying({ vehicle: v, t, action }: { vehicle: DemoVehicle; t: number; action?: ReactNode }) {
  const ui = useUi()
  const offline = v.status === "offline"
  const active = v.status === "active"
  const play = v.status === "idle" ? null : playAt(v, liveUntil(v, t))
  const next = active && play ? playAt(v, play.end) : null
  return (
    <View style={{ gap: 10 }}>
      <View style={{ flexDirection: "row", alignItems: "center", gap: 10 }}>
        <View style={{ flex: 1, gap: 1 }}>
          <Text style={type.card}>{offline ? `Last played ${play?.ad.brand}` : (play?.ad.brand ?? "Standby")}</Text>
          <Text style={{ ...type.meta, color: ui.muted }}>
            {offline
              ? `Signal lost ${v.minutesAgo} min ago`
              : play
                ? `${play.ad.campaign}, ${play.ad.advertiser}`
                : `Parked ${v.minutesAgo} min, no ad booked`}
          </Text>
        </View>
        <Pill {...STATUS[v.status]} />
        {action}
      </View>
      <View style={{ gap: 6 }}>
        <AdScreen ad={play?.ad ?? null} shape={v.kind} frozen={offline} />
        {active && play ? <SlotBar play={play} /> : null}
      </View>
      {next && play ? (
        <Text style={{ ...type.meta, color: ui.muted }}>
          {`Up next: ${next.ad.brand} in ${formatCountdown(play.end - t)}`}
        </Text>
      ) : null}
    </View>
  )
}

/** How far through its slot the ad is. On its own, as it moves more often than the words around it. */
function SlotBar({ play }: { play: Play }) {
  const ui = useUi()
  const t = useNow(0.25)
  const done = Math.min(1, Math.max(0, (t - play.start) / SLOT_SECONDS))
  return (
    <View style={{ height: 4, borderRadius: 2, backgroundColor: ui.track, overflow: "hidden" }}>
      <View style={{ width: `${done * 100}%`, height: 4, backgroundColor: play.ad.color }} />
    </View>
  )
}

function Stack({ children }: { children: ReactNode }) {
  return <View style={{ gap: GAP, paddingHorizontal: EDGE, paddingTop: 14 }}>{children}</View>
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <Card flush>
      <CardHeader title={title} />
      <Divided>{children}</Divided>
    </Card>
  )
}

function Swatch({ color }: { color: string | null }) {
  const ui = useUi()
  return (
    <View
      style={{ width: 14, height: 14, borderRadius: 4, backgroundColor: color ?? "transparent", borderWidth: color ? 0 : 1.5, borderColor: ui.faint }}
    />
  )
}

function AdLine({ ad, lead, trail, strong = false }: { ad: { brand: string; color: string }; lead?: string; trail: string; strong?: boolean }) {
  const ui = useUi()
  return (
    <View style={{ flexDirection: "row", alignItems: "center", gap: 10, paddingHorizontal: 14, paddingVertical: 10 }}>
      {lead ? <Text style={{ ...type.meta, color: ui.muted, fontVariant: ["tabular-nums"] }}>{lead}</Text> : null}
      <Swatch color={ad.color} />
      <Text style={{ ...type.label, fontWeight: strong ? "700" : "500", flex: 1 }}>{ad.brand}</Text>
      <Text style={{ ...type.meta, color: ui.muted }}>{trail}</Text>
    </View>
  )
}

function Stat({ label, value }: { label: string; value: string }) {
  const ui = useUi()
  return (
    <View style={{ flex: 1, gap: 2 }}>
      <Text style={type.section}>{value}</Text>
      <Text style={{ ...type.meta, color: ui.muted }}>{label}</Text>
    </View>
  )
}

function SignalBars({ bars }: { bars: number }) {
  const ui = useUi()
  return (
    <View
      accessible
      accessibilityLabel={`${bars} of 4 bars`}
      style={{ flexDirection: "row", alignItems: "flex-end", gap: 2 }}
    >
      {[1, 2, 3, 4].map((b) => (
        <View key={b} style={{ width: 4, height: 3 + b * 3, borderRadius: 1, backgroundColor: b <= bars ? ui.text : ui.track }} />
      ))}
    </View>
  )
}

function BackRow({ label, onBack, query }: { label: string; onBack: () => void; query: string }) {
  const [copied, setCopied] = useState(false)
  useEffect(() => {
    if (!copied) return
    const timer = setTimeout(() => setCopied(false), 2000)
    return () => clearTimeout(timer)
  }, [copied])
  return (
    <View style={{ flexDirection: "row", justifyContent: "space-between", gap: 12 }}>
      <SmallAction icon="chevron-left" label={label} onPress={onBack} />
      <SmallAction
        icon={copied ? "check" : "link"}
        label={copied ? "Copied" : "Copy link"}
        onPress={() => {
          // Opens the same view on the ops website.
          Clipboard.setStringAsync(`${OPS_SITE_URL}/map?${query}`).then(
            () => setCopied(true),
            () => {},
          )
        }}
      />
    </View>
  )
}

function SmallAction({ icon, label, onPress }: { icon: IconName; label: string; onPress: () => void }) {
  const ui = useUi()
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      hitSlop={{ top: 10, bottom: 10, left: 8, right: 8 }}
      style={({ pressed }) => ({ flexDirection: "row", alignItems: "center", gap: 4, minHeight: 24, opacity: pressed ? 0.6 : 1 })}
    >
      <Icon name={icon} size={16} color={ui.muted} />
      <Text style={{ ...type.label, color: ui.muted }} accessibilityLiveRegion="polite">
        {label}
      </Text>
    </Pressable>
  )
}

function Simulated() {
  const ui = useUi()
  return (
    <Text style={{ ...type.meta, color: ui.muted, textAlign: "center" }}>
      Demo data: simulated vehicles, positions and ads
    </Text>
  )
}
