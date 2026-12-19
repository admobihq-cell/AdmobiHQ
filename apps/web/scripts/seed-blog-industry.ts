/**
 * Seed the "industry" blog batch (competitor-informed OOH / DOOH explainers)
 * with real Pexels photos: a branded cover plus one inline photo per post.
 *
 * Only touches the slugs defined here, so it never overwrites posts that were
 * edited in /admin (unlike scripts/seed-blog.ts, which re-publishes its own set).
 *
 * Usage (from repo root):
 *   npm run seed:blog:industry -w web
 *
 * Needs DATABASE_URL, PAYLOAD_SECRET and API_KEY_PEXELS in the environment.
 * Photos are looked up by Pexels id at runtime; the photographer is credited in
 * the Media caption, as the Pexels license asks.
 */

import "../lib/load-env.ts"

import fs from "node:fs/promises"
import os from "node:os"
import path from "node:path"

import type { SerializedEditorState } from "@payloadcms/richtext-lexical/lexical"
import type { Payload } from "payload"
import sharp from "sharp"

import { getPayloadClient } from "@/lib/payload/get-payload"

type BlogTopic = "ooh" | "campaigns" | "product" | "company" | "insights"

type Photo = { id: number; alt: string }
type Segment = string | { text: string; href: string }
type Block =
  | { kind: "p"; segments: Segment[] }
  | { kind: "h2" | "h3"; text: string }
  | { kind: "img"; photo: Photo }

type Post = {
  slug: string
  title: string
  excerpt: string
  topic: BlogTopic
  publishedAt: string
  authorRole: string
  seoTitle: string
  seoDescription: string
  cover: { photo: Photo; badge: string; headline: [string, string]; subtitle: string }
  blocks: Block[]
}

// ---------------------------------------------------------------- Lexical ---

const textNode = (text: string) => ({
  type: "text",
  text,
  detail: 0,
  format: 0,
  mode: "normal",
  style: "",
  version: 1,
})

const linkNode = (text: string, url: string) => ({
  type: "link",
  children: [textNode(text)],
  direction: "ltr",
  format: "",
  indent: 0,
  version: 3,
  fields: { linkType: "custom", newTab: true, url },
})

const blockBase = { direction: "ltr", format: "", indent: 0, version: 1 }

function toLexical(
  blocks: Block[],
  mediaIds: Map<number, number | string>,
): SerializedEditorState {
  const children = blocks.map((b) => {
    if (b.kind === "p") {
      return {
        type: "paragraph",
        ...blockBase,
        textFormat: 0,
        children: b.segments.map((s) =>
          typeof s === "string" ? textNode(s) : linkNode(s.text, s.href),
        ),
      }
    }
    if (b.kind === "img") {
      return {
        type: "upload",
        version: 3,
        format: "",
        id: `img-${b.photo.id}`,
        relationTo: "media",
        value: mediaIds.get(b.photo.id)!,
        fields: null,
      }
    }
    return {
      type: "heading",
      tag: b.kind,
      ...blockBase,
      textFormat: 0,
      children: [textNode(b.text)],
    }
  })
  return {
    root: { type: "root", children, direction: "ltr", format: "", indent: 0, version: 1 },
  } as unknown as SerializedEditorState
}

// ----------------------------------------------------------------- Photos ---

const P = {
  taxi: { id: 12689746, alt: "A yellow taxi cab driving through a city street at night" },
  nairobiStreet: { id: 30908923, alt: "Busy urban street in Nairobi with matatus, trucks and shops" },
  nairobiTraffic: { id: 37993590, alt: "Busy Nairobi street and architecture scene" },
  nairobiHighway: { id: 10154857, alt: "Vehicles moving along a highway into Nairobi" },
  courier: { id: 33411898, alt: "A courier riding a motorcycle with a delivery box through the city" },
  courier2: { id: 13311393, alt: "A rider on a motorcycle moving along a city road" },
  billboards: { id: 41444096, alt: "A city street at night lined with illuminated digital billboards" },
  nightTraffic: { id: 14780175, alt: "Traffic on a city street with light trails and screens at night" },
  phoneMap: { id: 8824105, alt: "A person holding a smartphone showing a city map" },
  dashboard: { id: 577210, alt: "A laptop showing an analytics dashboard with charts" },
  dashboard2: { id: 577195, alt: "A turned-on laptop showing a reporting dashboard" },
} satisfies Record<string, Photo>

const SOURCES = {
  fireflyMartech: "https://martech.org/firefly-ups-the-ante-for-digital-out-of-home/",
  fireflyAdweek:
    "https://www.adweek.com/programmatic/how-firefly-is-trying-to-make-its-drivers-car-roofs-into-advertising-real-estate/",
  somoNyc: "https://screenversemedia.com/post/screenverse-and-somo-lighting-up-nyc-with-4-000-digital-taxi-tops",
  somoVegas: "https://www.sixteen-nine.net/2026/03/12/somo-launches-1200-screen-digital-taxi-network-in-las-vegas/",
  levvy: "https://techcabal.com/2026/01/19/how-levvy-box-turns-lagos-traffic-into-a-mobile-advertising-goldmine/",
  polygon: "https://techcentral.co.za/polygon-delivery-bikes-digital-billboards/251891",
  flyby:
    "https://www.zawya.com/en/press-release/companies-news/flyby-launches-1-000-moving-digital-advertising-screens-in-dubai-nw7u7j8b",
  deliveroo: "https://campaignme.com/deliveroo-turns-delivery-bikes-into-digital-billboards-in-abu-dhabi-with-flyby/",
  oaaa: "https://www.emarketer.com/content/ooh-revenues-hit--9-5-billion--proving-its-endurance-digital-first-world",
  pdooh: "https://advertisingweek.com/aw360/news/audience-first-border-free-pdoohs-next-chapter-in-the-us/21056/",
  broadsign: "https://billboardinsider.com/?p=140349",
}

const p = (...segments: Segment[]): Block => ({ kind: "p", segments })
const h2 = (text: string): Block => ({ kind: "h2", text })
const img = (photo: Photo): Block => ({ kind: "img", photo })
const link = (text: string, href: string): Segment => ({ text, href })

// ------------------------------------------------------------------ Posts ---

const POSTS: Post[] = [
  {
    slug: "what-nairobi-can-learn-from-new-york-taxi-top-advertising",
    title: "What Nairobi can learn from New York's taxi-top advertising market",
    excerpt:
      "Firefly and Somo spent years turning taxi roofs into a measurable ad channel in the US. Here is what carried over to Nairobi, what did not, and what we do differently.",
    topic: "ooh",
    publishedAt: "2026-11-24T08:00:00.000Z",
    authorRole: "OOH & campaigns",
    seoTitle: "Taxi-top advertising: Nairobi vs New York (Firefly, Somo) | Admobi Blog",
    seoDescription:
      "How US taxi-top networks like Firefly and Somo work, and what Nairobi advertisers can borrow: geo-zones, proof of play, driver economics and corridor planning.",
    cover: {
      photo: P.taxi,
      badge: "OOH & MEDIA",
      headline: ["What Nairobi can learn from", "New York's taxi tops"],
      subtitle: "Firefly, Somo and the Nairobi playbook",
    },
    blocks: [
      p(
        "Taxi-top advertising is not a new idea. In the United States it has been a proper media channel for years, with dedicated networks, trading desks and measurement vendors. Looking at how those networks are built is the fastest way to see what is genuinely transferable to Nairobi, and what is simply a different market.",
      ),
      h2("How Firefly framed the opportunity"),
      p(
        "Firefly launched in 2018 by offering rideshare drivers a digital display for the car roof, with ads that could be targeted by location, time of day and more. ",
        link("Trade coverage of the launch", SOURCES.fireflyMartech),
        " described ads switching on and off as vehicles entered and left geo-zones, and ",
        link("Adweek's profile", SOURCES.fireflyAdweek),
        " reported limits such as a cap of eight different ads per block and no more than eight seconds per ad, plus a revenue share for drivers. Those figures come from 2018 to 2022 reporting, so treat them as a snapshot of how the model was pitched, not the company's current terms.",
      ),
      h2("How Somo scaled it in the largest taxi market"),
      p(
        "Somo, part of the Mexican OOH group GPO Vallas, runs the other big name. It operates roughly ",
        link("4,000 digital taxi tops in New York City", SOURCES.somoNyc),
        " with its partner Creative Mobile Media, and in March 2026 it ",
        link("launched a 1,200-vehicle network in Las Vegas", SOURCES.somoVegas),
        " where each vehicle carries three screens: two on the roof and one in the rear window. The lesson is less about screen count and more about density: a network that blankets a few dense districts is easier to plan and sell than a thin spread across a whole country.",
      ),
      img(P.nairobiStreet),
      h2("What carries over to Nairobi"),
      p(
        "Three ideas transfer directly. First, location is the product: advertisers buy where the vehicle is, not just that a screen exists. Second, proof matters, because a moving screen is only credible if the plays can be verified. Third, driver economics decide network quality: partners who are paid fairly for active hours keep screens on and maintained.",
      ),
      h2("What does not carry over"),
      p(
        "Nairobi traffic does not look like Manhattan. Demand concentrates on arterials like Mombasa Road and Waiyaki Way, matatus and boda bodas share the road with taxis, and the strongest estate-level reach often comes from delivery riders rather than yellow cabs. Planning a campaign by corridor and time window, rather than by borough or neighbourhood polygon, is what actually fits how the city moves.",
      ),
      h2("How Admobi applies this"),
      p(
        "Admobi plans taxi-top flights by corridor and time window, verifies plays with GPS proof of play, and pays driver and rider partners monthly to M-Pesa based on active screen hours. Delivery bike units sit alongside taxi tops for estate-level depth. If you want to test it, a single-corridor day burst is the cheapest way to see how a moving screen performs against your current channels.",
      ),
    ],
  },
  {
    slug: "geo-fenced-moving-ads-how-location-based-switching-works",
    title: "Geo-fenced ads on a moving vehicle: how location-based switching works",
    excerpt:
      "A moving screen should show the right ad in the right place. A plain-language look at geo-zones, schedules and GPS logs, and how to brief them well.",
    topic: "product",
    publishedAt: "2026-11-30T08:00:00.000Z",
    authorRole: "Campaign operations",
    seoTitle: "How geo-fenced moving ads work on taxi tops | Admobi Blog",
    seoDescription:
      "Geo-zones, time windows and GPS logs explained: how a moving LED screen switches creative by location, and how to write a brief that uses it well.",
    cover: {
      photo: P.phoneMap,
      badge: "PRODUCT",
      headline: ["Geo-fenced ads on", "a moving vehicle"],
      subtitle: "How location-based switching works",
    },
    blocks: [
      p(
        "A billboard stays where it is, so the audience changes around it. A taxi-top screen is the opposite: the audience changes because the screen moves. That is the whole appeal, and it only works if the screen knows where it is and the right creative plays at the right moment.",
      ),
      h2("The basic idea: zones, schedules, creative"),
      p(
        "Location-based switching has three ingredients. A zone is an area drawn on a map, such as a corridor, an estate cluster or a few blocks around a retail park. A schedule says when a zone is active: a lunch window, the evening commute, a weekend. A creative is the ad itself. When a vehicle's GPS position falls inside an active zone, the matching creative plays; when it leaves, the screen moves on to something else.",
      ),
      p(
        "This is not an Admobi invention. Firefly's US network was pitched on exactly this logic, with ",
        link("ads switching as cars entered and left geo-zones", SOURCES.fireflyMartech),
        ", and the same model underpins most moving-media networks today.",
      ),
      img(P.nairobiHighway),
      h2("Why corridors work better than pins in Nairobi"),
      p(
        "A vehicle crosses a corridor in minutes, so drawing a tiny circle around one shop rarely produces many plays. Corridors and clusters give the schedule room to work: a retail brand can own a commute corridor in the evening and an estate cluster at lunch, and a delivery bike unit can cover the estate-level depth a taxi cannot. Admobi's own planning is built around corridors and time windows for this reason.",
      ),
      h2("Proof: the GPS log is the receipt"),
      p(
        "Every play is tied to a position and a time. That log is what lets an advertiser check that the Waiyaki Way evening window actually ran on Waiyaki Way in the evening, and it is the same data that drives partner payouts. If a network cannot show you the log, you are buying on trust.",
      ),
      h2("How to brief for it"),
      p(
        "Name the corridors or clusters, name the time windows, and say what should happen outside them. Keep creative short enough to land inside the window a vehicle spends in a zone. Decide up front what you will measure: plays per zone, plays per window, or a downstream signal such as visits or enquiries. The clearer the zone and schedule, the cleaner the report at the end.",
      ),
    ],
  },
  {
    slug: "delivery-bike-ooh-from-dubai-to-johannesburg-and-lagos",
    title: "Delivery-bike and moving-screen OOH, from Dubai to Johannesburg to Lagos",
    excerpt:
      "Flyby, Polygon and Levvy Box are all putting screens on moving vehicles in emerging markets. What they are building, what is still unproven, and why it matters in Nairobi.",
    topic: "ooh",
    publishedAt: "2026-12-04T08:00:00.000Z",
    authorRole: "OOH & campaigns",
    seoTitle: "Delivery-bike OOH: Flyby, Polygon, Levvy Box and Nairobi | Admobi Blog",
    seoDescription:
      "A tour of moving-screen OOH on delivery bikes and ride-hailing cars in Dubai, Johannesburg and Lagos, and what it signals for Kenyan advertisers.",
    cover: {
      photo: P.courier,
      badge: "OOH & MEDIA",
      headline: ["Delivery-bike OOH:", "Dubai to Joburg to Lagos"],
      subtitle: "Who else is putting screens on the move",
    },
    blocks: [
      p(
        "Moving-screen advertising has spread well beyond New York. In the last few years operators in the Gulf, South Africa and Nigeria have all put digital media on delivery riders and ride-hailing vehicles. Here is a short, factual tour of what is publicly known, and the limits of that public information.",
      ),
      h2("Dubai and Abu Dhabi: Flyby"),
      p(
        "Flyby announced ",
        link("1,000 moving digital screens in Dubai", SOURCES.flyby),
        " and piloted ",
        link("Deliveroo bikes as digital billboards in Abu Dhabi", SOURCES.deliveroo),
        ". Its boxes carry GPS and connectivity so impressions can be reported in near real time. In the Abu Dhabi pilot the ads were still images, chosen to prioritise road safety, which is a useful reminder that rider safety shapes creative rules.",
      ),
      h2("Johannesburg: Polygon"),
      p(
        link("Polygon's smart boxes", SOURCES.polygon),
        " put synced displays on delivery bikes and scooters, with ads delivered by location and time of day and audience measurement for reach and frequency. Rollout so far is in Johannesburg.",
      ),
      img(P.courier2),
      h2("Lagos: Levvy Box"),
      p(
        link("TechCabal's profile of Levvy Box", SOURCES.levvy),
        " describes a Lagos operator that began testing mobile advertising on ride-hailing vehicles such as Uber and inDrive in early 2024, taking inspiration from coordinated taxi advertising in cities like New York.",
      ),
      h2("What is still unproven"),
      p(
        "Almost everything public about these networks is about reach, fleet size and measurement capability. We did not find independent, quantified brand-lift or sales results for LED delivery-box campaigns. That is not a criticism of any one operator; the format is young. It does mean advertisers should ask any vendor, Admobi included, exactly how a campaign will be measured before they book.",
      ),
      h2("Why this matters in Nairobi"),
      p(
        "Nairobi has the ingredients that make delivery-bike OOH work elsewhere: dense estates, heavy food and parcel delivery, and traffic that makes arterial billboards hard to read. Admobi runs delivery bike flights alongside taxi tops, scheduled by estate cluster and lunch or evening peaks, with the same creative checks and GPS proof of play as the taxi-top units.",
      ),
    ],
  },
  {
    slug: "programmatic-dooh-is-being-judged-like-digital-media",
    title: "Programmatic DOOH is now being judged like digital media",
    excerpt:
      "US out-of-home revenue hit a record in 2025 and programmatic DOOH is held to search-and-social standards. What buyers now expect, and what it means for Kenyan advertisers.",
    topic: "insights",
    publishedAt: "2026-12-09T08:00:00.000Z",
    authorRole: "Campaign operations",
    seoTitle: "Programmatic DOOH trends and what Kenyan advertisers should expect | Admobi Blog",
    seoDescription:
      "US OOH hit $9.46B in 2025 and programmatic DOOH is benchmarked against digital media. What that means for measurement and proof in Kenya.",
    cover: {
      photo: P.billboards,
      badge: "INSIGHTS",
      headline: ["Programmatic DOOH is judged", "like digital media now"],
      subtitle: "What US trends mean for Kenyan buyers",
    },
    blocks: [
      p(
        "Out-of-home used to be bought on a rate card and a handshake. In the United States that has changed fast, and the expectations that came with it are starting to reach other markets.",
      ),
      h2("The headline numbers"),
      p(
        "The OAAA reported that US out-of-home revenue reached a record ",
        link("$9.46 billion in 2025, with 19 straight quarters of growth", SOURCES.oaaa),
        ". Digital is the growth engine, though static formats still hold a majority share of the market, so this is a story of digital adding to OOH rather than replacing it.",
      ),
      img(P.nightTraffic),
      h2("Programmatic is now benchmarked like search and social"),
      p(
        "One recent industry piece argues that US programmatic DOOH has moved past the adoption stage and is ",
        link("measured against search, social and display", SOURCES.pdooh),
        " on audience precision, measurement and speed. In the same direction, Broadsign's 2026 report, drawn from transactions on its own and Place Exchange's platforms, showed ",
        link("screens and billboards as the leading asset types by spend", SOURCES.broadsign),
        ". The global data is not US-specific, but the direction is clear.",
      ),
      h2("Measurement is still the friction"),
      p(
        "The same coverage is candid that measurement standards remain fragmented across networks, which makes cross-network buying harder. For moving media the equation is simpler in one way, because every play already carries a position and a timestamp, and harder in another, because audiences are not captive in front of a fixed screen.",
      ),
      h2("What Kenyan advertisers should ask for"),
      p(
        "You do not need a programmatic stack to borrow the expectations. Ask for plays by zone and time window, a clear definition of what counts as a play, creative approval before launch, and an agreed downstream metric such as visits, calls or code redemptions. If a vendor can only talk about impressions in the abstract, keep asking.",
      ),
      p(
        "That is the standard Admobi holds itself to: GPS proof of play on every flight, procurement-ready exports on longer books, and a reporting conversation before the campaign starts, not after.",
      ),
    ],
  },
  {
    slug: "measuring-foot-traffic-lift-from-moving-outdoor-ads",
    title: "How to measure foot-traffic lift from moving outdoor ads",
    excerpt:
      "Impressions are easy to claim and hard to defend. A practical guide to exposed-versus-control measurement, and what is realistic for a first Nairobi campaign.",
    topic: "campaigns",
    publishedAt: "2026-12-14T08:00:00.000Z",
    authorRole: "Campaign operations",
    seoTitle: "Measuring foot-traffic lift from taxi-top and bike OOH | Admobi Blog",
    seoDescription:
      "How exposed-versus-control foot-traffic measurement works for moving OOH, and how to set up a realistic measurement plan for a Nairobi campaign.",
    cover: {
      photo: P.nightTraffic,
      badge: "CAMPAIGNS",
      headline: ["Measuring foot-traffic lift", "from moving outdoor ads"],
      subtitle: "A practical guide for advertisers",
    },
    blocks: [
      p(
        "The most common question after a moving-media flight is simple: did it send people into the shop? Answering it honestly takes a bit of design up front. This guide covers the method the US networks use, and how to adapt it to a first campaign in Nairobi.",
      ),
      h2("The exposed-versus-control method"),
      p(
        "Firefly has described measuring foot-traffic lift by comparing people who were exposed to an ad on a car roof with a matched control group who were not, then tracking visits to a store within a trailing attribution window (",
        link("reported here", SOURCES.fireflyMartech),
        "). The idea is general: you need a group that saw the ad, a comparable group that did not, and a visit signal for both.",
      ),
      img(P.dashboard),
      h2("What you need before launch"),
      p(
        "Define the outcome (store visits, calls, bookings or code redemptions), the window (for example, seven days after exposure), and the geography. Decide the comparison: the same corridor in an earlier period, or a comparable corridor with no flight. Agree how plays will be reported so exposure can be tied to places and times rather than to a single total.",
      ),
      h2("What is realistic in Nairobi"),
      p(
        "Large-scale device-level panels are not available in every market, so start with signals you control. A unique phone number or WhatsApp link per creative, a redemption code on the screen, a landing page that only the flight points to, or a simple count of in-store visits on flight days against a baseline. These are crude compared with a panel, but they are honest, cheap and repeatable.",
      ),
      h2("Keep the test small and clean"),
      p(
        "Change one thing at a time. A single-corridor day burst or a one-week bike flight in one estate cluster is enough to see whether there is a signal, and it keeps attribution simple. Scale only after you have a baseline you trust.",
      ),
      img(P.dashboard2),
      h2("What the GPS log adds"),
      p(
        "Because every Admobi play is logged with a position and time, you can line up outcome spikes against the exact windows and corridors that ran, instead of guessing from a campaign total. Ask for the log early and plan your comparison around it.",
      ),
    ],
  },
]

// ----------------------------------------------------------------- Images ---

async function pexelsPhoto(id: number) {
  const key = process.env.API_KEY_PEXELS?.trim()
  if (!key) throw new Error("API_KEY_PEXELS is not set")
  const res = await fetch(`https://api.pexels.com/v1/photos/${id}`, {
    headers: { Authorization: key },
  })
  if (!res.ok) throw new Error(`Pexels photo ${id}: ${res.status}`)
  const j = (await res.json()) as { photographer: string; src: { large2x: string } }
  const bytes = Buffer.from(await (await fetch(j.src.large2x)).arrayBuffer())
  return { bytes, photographer: j.photographer }
}

const esc = (s: string) =>
  s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;")

async function renderCover(bytes: Buffer, c: Post["cover"]) {
  const svg = `
<svg width="1920" height="1080" xmlns="http://www.w3.org/2000/svg">
  <defs><linearGradient id="g" x1="0" y1="0" x2="0" y2="1">
    <stop offset="0" stop-color="#0f0f0f" stop-opacity="0.25"/>
    <stop offset="0.45" stop-color="#0f0f0f" stop-opacity="0.35"/>
    <stop offset="1" stop-color="#0f0f0f" stop-opacity="0.92"/></linearGradient></defs>
  <rect width="1920" height="1080" fill="url(#g)"/>
  <text x="120" y="720" fill="#d4d4d4" font-family="system-ui, sans-serif" font-size="28" letter-spacing="6">${esc(c.badge)}</text>
  <text x="120" y="810" fill="#fafafa" font-family="system-ui, sans-serif" font-size="68" font-weight="600">${esc(c.headline[0])}</text>
  <text x="120" y="895" fill="#fafafa" font-family="system-ui, sans-serif" font-size="68" font-weight="600">${esc(c.headline[1])}</text>
  <text x="120" y="965" fill="#d4d4d4" font-family="system-ui, sans-serif" font-size="32">${esc(c.subtitle)}</text>
</svg>`
  return sharp(bytes)
    .resize(1920, 1080, { fit: "cover" })
    .composite([{ input: Buffer.from(svg) }])
    .jpeg({ quality: 82, mozjpeg: true })
    .toBuffer()
}

async function ensureMedia(
  payload: Payload,
  alt: string,
  caption: string,
  filename: string,
  bytes: Buffer,
) {
  const existing = await payload.find({
    collection: "media",
    limit: 1,
    where: { and: [{ alt: { equals: alt } }, { mimeType: { equals: "image/jpeg" } }] },
  })
  if (existing.docs[0]) return existing.docs[0].id

  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "admobi-blog-"))
  const file = path.join(dir, filename)
  await fs.writeFile(file, bytes)
  const media = await payload.create({
    collection: "media",
    data: { alt, caption },
    filePath: file,
  })
  await fs.rm(dir, { recursive: true, force: true })
  return media.id
}

// ------------------------------------------------------------------- Seed ---

async function upsert(payload: Payload, post: Post) {
  const mediaIds = new Map<number, number | string>()

  // Inline photos
  for (const b of post.blocks) {
    if (b.kind !== "img" || mediaIds.has(b.photo.id)) continue
    const { bytes, photographer } = await pexelsPhoto(b.photo.id)
    const jpg = await sharp(bytes).resize({ width: 1600, withoutEnlargement: true }).jpeg({ quality: 82 }).toBuffer()
    mediaIds.set(
      b.photo.id,
      await ensureMedia(payload, b.photo.alt, `Photo: ${photographer} / Pexels`, `pexels-${b.photo.id}.jpg`, jpg),
    )
  }

  // Cover
  const coverAlt = `Cover: ${post.title}`
  const { bytes: coverSrc, photographer } = await pexelsPhoto(post.cover.photo.id)
  const coverPng = await renderCover(coverSrc, post.cover)
  const coverId = await ensureMedia(
    payload,
    coverAlt,
    `Photo: ${photographer} / Pexels`,
    `${post.slug}-cover.jpg`,
    coverPng,
  )

  const data = {
    title: post.title,
    slug: post.slug,
    excerpt: post.excerpt,
    featuredImage: coverId,
    authorName: "Admobi editorial",
    authorRole: post.authorRole,
    publishedAt: post.publishedAt,
    topic: post.topic,
    body: toLexical(post.blocks, mediaIds) as never,
    featured: false,
    seoTitle: post.seoTitle,
    seoDescription: post.seoDescription,
    _status: "published" as const,
  }

  const found = await payload.find({
    collection: "blog-posts",
    limit: 1,
    where: { slug: { equals: post.slug } },
  })
  if (found.docs[0]) {
    await payload.update({ collection: "blog-posts", id: found.docs[0].id, data, draft: false })
    console.log(`Blog post (updated & published): ${post.title}`)
  } else {
    await payload.create({ collection: "blog-posts", draft: false, data })
    console.log(`Blog post (published): ${post.title}`)
  }
  console.log(`  → /blog/${post.slug}`)
}

async function seed() {
  if (!process.env.DATABASE_URL?.trim() || !process.env.PAYLOAD_SECRET?.trim()) {
    console.error("Set DATABASE_URL and PAYLOAD_SECRET before seeding.")
    process.exit(1)
  }
  const payload = await getPayloadClient()
  for (const post of POSTS) await upsert(payload, post)
  console.log(`\nSeeded ${POSTS.length} industry blog posts.`)
  process.exit(0)
}

seed().catch((error) => {
  console.error(error)
  process.exit(1)
})
