import type { Daypart } from "./analytics"
import type { CampaignMarket } from "./enums"

/*
 * How many people most likely see a taxi-top ad. An estimate built from published traffic counts,
 * never a measurement: always show the low to high range and call it an estimate.
 *
 * Views of one play = (people in view when it starts + people who come into view while it runs)
 *                     x the chance they look.
 *
 * Each play counts once, so never multiply by the share of the loop as well. The same person seeing
 * two plays is two views. A parked screen on a street still counts; one parked off-road must not be
 * passed in.
 *
 * Sources
 *  [J23] JICA/NaMATA, Technical Report: Manual of Demand Forecast. 24-hour counts, Oct-Dec 2023.
 *        https://openjicareport.jica.go.jp/pdf/12391272_03.pdf (tables 2.5, 2.6, 2.7, 3.3, 6.1)
 *  [J05] JICA NUTRANS, Moi Avenue counts, 06:30-18:30, Aug 2005.
 *        https://openjicareport.jica.go.jp/pdf/11823093_16.pdf (tables 29.5-1, 29.5-2)
 *  [C20] CDKN/NMS, walkers per day, Dec 2020.
 *        https://cdkn.org/wp-content/uploads/2021/06/CDKN-NMT-Report-WEB.pdf (figure 1)
 *  [GEO] Geopath, viewshed and fleet pages. https://geopath.atlassian.net/wiki/spaces/GEOP
 * Anything marked ASSUMED has no source. Replace those first, from the screens' own GPS.
 */

/** Saved with every estimate (`model_version`). Change it whenever a number below changes. */
export const IMPRESSION_MODEL_VERSION = "modelled-2026-12-v1"

/** low, likely, high */
type Spread = readonly [low: number, likely: number, high: number]
export type ViewRange = { low: number; likely: number; high: number }

type RoadCount = {
  /** Vehicles a day, both ways. */
  motorcycles: number
  cars: number
  matatus: number
  buses: number
  /** Cars to take off because they were on the elevated Expressway, where a taxi can't be seen. */
  expresswayCars: Spread
  /** Walkers a day, both ways. */
  walkers: Spread
}

// [J23] prints "passenger car units". ASSUMED: it used the units per vehicle from its table 6.1.
const fromCarUnits = (u: { motorcycles: number; cars: number; matatus: number; buses: number }) => ({
  motorcycles: u.motorcycles / 0.5,
  cars: u.cars,
  matatus: u.matatus / 1.74,
  buses: u.buses / 2,
})

const NO_EXPRESSWAY: Spread = [0, 0, 0]
/** The operator reported about 50,000 vehicles a day in Feb 2023; how many pass each count point is ASSUMED. */
const EXPRESSWAY: Spread = [50_000, 25_000, 0]

// [J05] counted 06:30-18:30. These stretch it to 24 hours and must agree with the shares below:
// that window holds about two thirds of vehicles and four fifths of CBD walkers.
const fullDayVehicles = (twelveHours: number) => twelveHours / (2 / 3)
const fullDayWalkers = (twelveHours: number) => twelveHours / 0.8

/** Karen has no published counts, so it has no entry and no estimate. */
const ROADS: Partial<Record<CampaignMarket, RoadCount>> = {
  // [J05] average of four stretches of Moi Avenue: 15,090 vehicles in 12 hours. Old, but the road was
  // already full. ASSUMED: its "medium" vehicles are matatus and its "heavy" ones are buses.
  CBD: {
    motorcycles: fullDayVehicles(15_090 * 0.03),
    cars: fullDayVehicles(15_090 * 0.83),
    matatus: fullDayVehicles(15_090 * 0.06),
    buses: fullDayVehicles(15_090 * 0.08),
    expresswayCars: NO_EXPRESSWAY,
    walkers: [fullDayWalkers(40_924), fullDayWalkers(59_677), fullDayWalkers(79_977)],
  },
  // [J23] DTA05 Waiyaki Way. [C20] nearest points: Mugumo Road and Park Road.
  Westlands: {
    ...fromCarUnits({ motorcycles: 3_107, cars: 54_393, matatus: 5_540, buses: 12_693 }),
    expresswayCars: EXPRESSWAY,
    walkers: [4_514, 8_004, 11_494],
  },
  // [J23] DTA08 Ngong Road. [C20] nearest points: Mugumo Road and Isaac Gathanju Road.
  Kilimani: {
    ...fromCarUnits({ motorcycles: 7_545, cars: 39_088, matatus: 758, buses: 8_930 }),
    expresswayCars: NO_EXPRESSWAY,
    walkers: [4_514, 5_382, 6_250],
  },
  // [J23] DTA03 Mombasa Road. [C20] Likoni Road and Lunga Lunga Road near it.
  "Mombasa Rd": {
    ...fromCarUnits({ motorcycles: 8_762, cars: 92_753, matatus: 4_186, buses: 11_363 }),
    expresswayCars: EXPRESSWAY,
    walkers: [8_511, 8_964, 9_416],
  },
  // [J23] DTA02 Jogoo Road. [C20] average of the six eastern points.
  Eastlands: {
    ...fromCarUnits({ motorcycles: 8_489, cars: 26_497, matatus: 3_836, buses: 25_317 }),
    expresswayCars: NO_EXPRESSWAY,
    walkers: [4_357, 8_465, 15_595],
  },
}

/** People per vehicle, [J23] table 2.5. "Bus" there runs from minibuses (16.1) to medium buses (37.16). */
const PEOPLE_PER = { motorcycle: 1.5, car: 1.22, matatu: 11.2 }
const PEOPLE_PER_BUS: Spread = [16.1, 26.6, 37.16]
/**
 * ASSUMED: share of bus and matatu passengers with a clear view out towards the taxi. Half the seats
 * are on the far side, so 0.5 is the most it can be, and aisle seats and standing passengers see less.
 */
const WINDOW_VIEW: Spread = [0.15, 0.3, 0.5]

/** ASSUMED: share of a day's vehicles, and of its walkers, in each time of day. */
const RIDER_SHARE: Record<Daypart, number> = { morning: 0.28, midday: 0.27, evening: 0.29, night: 0.16 }
const WALKER_SHARE: Record<Daypart, number> = { morning: 0.32, midday: 0.25, evening: 0.33, night: 0.1 }
/** Read off the Moi Avenue charts in [J05]: shoppers, so the middle of the day is busiest. */
const CBD_WALKER_SHARE: Record<Daypart, number> = { morning: 0.25, midday: 0.38, evening: 0.31, night: 0.06 }
/** Lengths of DAYPART_HOURS in analytics.ts. */
const HOURS: Record<Daypart, number> = { morning: 5, midday: 5, evening: 5, night: 9 }

/** km/h. [J23] table 3.3: 21.2 on average, 8.3 at the peak hour. Free-flowing at night is ASSUMED. */
const SPEED: Record<Daypart, number> = { morning: 15, midday: 21, evening: 15, night: 40 }
/** ASSUMED: how far off the speed could be. Slower traffic means more people in view, so low views = fast. */
const SPEED_FACTOR: Spread = [1.5, 1, 1 / 1.5]

/**
 * Metres of road from which the screen can be read. The two faces point sideways, and past 60 degrees
 * a screen can't be read [GEO], so someone 8 m to the side has about 28 m. The high end is how far
 * a 960 x 320 mm panel can be noticed at all (39 m each way).
 */
const VIEW_METRES: Spread = [14, 28, 67]

/** Chance that someone who could see it looks. Worked out from one US bus example [GEO]; ASSUMED to carry over. */
const LOOKS: Spread = [0.26, 0.4, 0.53]

/** ASSUMED: the counts are on main roads and taxis also use quieter ones, so an average street has fewer people. */
const STREET_MIX: Spread = [0.3, 0.6, 1]

const WALKING_KMH = 4.5

/** People who could see the screen during one play, before the chance that they look. */
export function peopleInView(p: {
  walkersPerHour: number
  /** People in vehicles, both ways. */
  ridersPerHour: number
  trafficKmh: number
  taxiKmh: number
  viewMetres: number
  seconds: number
}): number {
  const viewKm = p.viewMetres / 1000
  const hours = p.seconds / 3600
  const walkers = (p.walkersPerHour / WALKING_KMH) * (viewKm + Math.max(p.taxiKmh, WALKING_KMH) * hours)
  // Moving with the traffic, a taxi meets the oncoming half twice as fast; parked, the whole flow
  // passes it. Both come to ridersPerHour x hours.
  const riders = p.ridersPerHour * (viewKm / p.trafficKmh + hours)
  return walkers + riders
}

const KNOBS = ["buses", "windows", "expressway", "walkers", "speed", "view", "looks", "streets"] as const
type Knob = (typeof KNOBS)[number]

function views(road: RoadCount, market: string, daypart: Daypart, seconds: number, at: (knob: Knob) => 0 | 1 | 2): number {
  const cars = Math.max(0, road.cars - road.expresswayCars[at("expressway")])
  const ridersPerDay =
    road.motorcycles * PEOPLE_PER.motorcycle +
    cars * PEOPLE_PER.car +
    (road.matatus * PEOPLE_PER.matatu + road.buses * PEOPLE_PER_BUS[at("buses")]) * WINDOW_VIEW[at("windows")]
  const walkerShare = market === "CBD" ? CBD_WALKER_SHARE : WALKER_SHARE
  const kmh = SPEED[daypart] * SPEED_FACTOR[at("speed")]
  return (
    peopleInView({
      walkersPerHour: (road.walkers[at("walkers")] * walkerShare[daypart]) / HOURS[daypart],
      ridersPerHour: (ridersPerDay * RIDER_SHARE[daypart]) / HOURS[daypart],
      trafficKmh: kmh,
      taxiKmh: kmh,
      viewMetres: VIEW_METRES[at("view")],
      seconds,
    }) *
    LOOKS[at("looks")] *
    STREET_MIX[at("streets")]
  )
}

/** Views of one play in an area at a time of day, or null where there are no counts to work from. */
export function viewsPerPlay(market: string, daypart: Daypart, seconds: number): ViewRange | null {
  const road = Object.hasOwn(ROADS, market) ? ROADS[market as CampaignMarket] : undefined
  if (!road || !(seconds > 0)) return null
  const likely = views(road, market, daypart, seconds, () => 1)
  // Everything being wrong the same way at once is unlikely, so the unknowns add up as squares.
  const spread = (end: 0 | 2) =>
    Math.sqrt(
      KNOBS.reduce((sum, knob) => {
        const moved = views(road, market, daypart, seconds, (k) => (k === knob ? end : 1))
        return sum + Math.log(moved / likely) ** 2
      }, 0),
    )
  return { low: likely * Math.exp(-spread(0)), likely, high: likely * Math.exp(spread(2)) }
}

/**
 * Estimated views of a set of plays. `views` is null, never 0, when no area has counts.
 * `withoutData` names the areas left out, so a screen can say the total doesn't include them.
 * The ends are added up too: the same unknowns sit behind every area, so they don't cancel out.
 */
export function estimateViews(
  plays: readonly { market: string; daypart: Daypart; plays: number }[],
  seconds: number,
): { views: ViewRange | null; withoutData: string[] } {
  const total = { low: 0, likely: 0, high: 0 }
  const withoutData = new Set<string>()
  let any = false
  for (const p of plays) {
    const each = viewsPerPlay(p.market, p.daypart, seconds)
    if (!each) {
      withoutData.add(p.market)
      continue
    }
    any = true
    total.low += each.low * p.plays
    total.likely += each.likely * p.plays
    total.high += each.high * p.plays
  }
  return {
    views: any ? { low: Math.round(total.low), likely: Math.round(total.likely), high: Math.round(total.high) } : null,
    withoutData: [...withoutData],
  }
}
