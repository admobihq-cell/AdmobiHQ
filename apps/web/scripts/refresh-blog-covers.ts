/**
 * Rebuild the cover image of every blog post as a light (~200 KB) JPEG from a
 * photo that matches its subject, using the same branded cover as
 * seed-blog-industry.ts. Heavy PNG covers made the first image-optimizer hit
 * slow enough to fail, so this also serves as the "re-encode covers" tool.
 *
 * Only `featuredImage` is written; titles, bodies and everything edited in
 * /admin stay as they are. Safe to re-run: covers are matched by alt text.
 *
 * Usage (from repo root):
 *   npm run refresh:blog-covers -w web
 *
 * Needs DATABASE_URL, PAYLOAD_SECRET, API_KEY_PEXELS (and BLOB_READ_WRITE_TOKEN
 * for production storage) in the environment.
 */

import "../lib/load-env.ts"

import fs from "node:fs/promises"
import os from "node:os"
import path from "node:path"

import sharp from "sharp"

import { getPayloadClient } from "@/lib/payload/get-payload"

type Cover = {
  slug: string
  pexelsId: number
  badge: string
  headline: [string, string]
  subtitle: string
}

const COVERS: Cover[] = [
  {
    slug: "traditional-ooh-vs-moving-led-taxi-tops-kenya",
    pexelsId: 6594779, // empty roadside billboards over a highway
    badge: "OOH & MEDIA",
    headline: ["Traditional OOH vs", "moving LED taxi tops"],
    subtitle: "Nairobi advertiser guide",
  },
  {
    slug: "planning-nairobi-taxi-top-campaign-corridors",
    pexelsId: 15496542, // Nairobi highway and skyline
    badge: "CAMPAIGNS",
    headline: ["Planning a taxi-top", "campaign by corridor"],
    subtitle: "Brief checklist for Nairobi advertisers",
  },
  {
    slug: "gps-proof-of-play-outdoor-advertising-kenya",
    pexelsId: 10731974, // phone GPS on a car dashboard at night
    badge: "PRODUCT",
    headline: ["What GPS proof-of-play", "means for outdoor ads"],
    subtitle: "Verifying every play in Kenya",
  },
  {
    slug: "delivery-bike-ooh-lunch-hour-estates-nairobi",
    pexelsId: 36547280, // delivery rider with a cargo box past residential blocks
    badge: "OOH & MEDIA",
    headline: ["Delivery bike OOH:", "estates at lunch hour"],
    subtitle: "Reaching Nairobi neighbourhoods",
  },
  {
    slug: "cost-of-taxi-top-led-advertising-nairobi",
    pexelsId: 5833259, // calculator, phone and planning notebook
    badge: "INSIGHTS",
    headline: ["What taxi-top LED", "ads cost in Nairobi"],
    subtitle: "Indicative KES pricing guide",
  },
  {
    slug: "sme-first-ooh-campaign-nairobi-guide",
    pexelsId: 30019690, // shop owner behind a kiosk counter
    badge: "CAMPAIGNS",
    headline: ["Your first OOH", "campaign, for small business"],
    subtitle: "A practical Nairobi guide",
  },
  {
    slug: "how-admobi-driver-partner-network-works",
    pexelsId: 5835441, // taxi driver at the wheel
    badge: "COMPANY",
    headline: ["Inside the Admobi", "partner network"],
    subtitle: "Drivers, riders & payouts",
  },
  // Industry batch (see seed-blog-industry.ts)
  {
    slug: "what-nairobi-can-learn-from-new-york-taxi-top-advertising",
    pexelsId: 12689746,
    badge: "OOH & MEDIA",
    headline: ["What Nairobi can learn from", "New York's taxi tops"],
    subtitle: "Firefly, Somo and the Nairobi playbook",
  },
  {
    slug: "geo-fenced-moving-ads-how-location-based-switching-works",
    pexelsId: 8824105,
    badge: "PRODUCT",
    headline: ["Geo-fenced ads on", "a moving vehicle"],
    subtitle: "How location-based switching works",
  },
  {
    slug: "delivery-bike-ooh-from-dubai-to-johannesburg-and-lagos",
    pexelsId: 33411898,
    badge: "OOH & MEDIA",
    headline: ["Delivery-bike OOH:", "Dubai to Joburg to Lagos"],
    subtitle: "Who else is putting screens on the move",
  },
  {
    slug: "programmatic-dooh-is-being-judged-like-digital-media",
    pexelsId: 41444096,
    badge: "INSIGHTS",
    headline: ["Programmatic DOOH is judged", "like digital media now"],
    subtitle: "What US trends mean for Kenyan buyers",
  },
  {
    slug: "measuring-foot-traffic-lift-from-moving-outdoor-ads",
    pexelsId: 14780175,
    badge: "CAMPAIGNS",
    headline: ["Measuring foot-traffic lift", "from moving outdoor ads"],
    subtitle: "A practical guide for advertisers",
  },
]

const esc = (s: string) =>
  s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;")

async function pexelsPhoto(id: number) {
  const key = process.env.API_KEY_PEXELS?.trim()
  if (!key) throw new Error("API_KEY_PEXELS is not set")
  const res = await fetch(`https://api.pexels.com/v1/photos/${id}`, {
    headers: { Authorization: key },
  })
  if (!res.ok) throw new Error(`Pexels photo ${id}: ${res.status}`)
  const j = (await res.json()) as { photographer: string; src: { large2x: string } }
  return {
    bytes: Buffer.from(await (await fetch(j.src.large2x)).arrayBuffer()),
    photographer: j.photographer,
  }
}

async function renderCover(bytes: Buffer, c: Cover) {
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

async function run() {
  if (!process.env.DATABASE_URL?.trim() || !process.env.PAYLOAD_SECRET?.trim()) {
    console.error("Set DATABASE_URL and PAYLOAD_SECRET first.")
    process.exit(1)
  }
  const payload = await getPayloadClient()

  for (const c of COVERS) {
    const found = await payload.find({
      collection: "blog-posts",
      limit: 1,
      draft: false,
      depth: 0,
      where: { slug: { equals: c.slug } },
    })
    const post = found.docs[0]
    if (!post) {
      console.log(`skip (not found): ${c.slug}`)
      continue
    }

    const alt = `Cover: ${post.title}`
    const existing = await payload.find({
      collection: "media",
      limit: 1,
      where: { and: [{ alt: { equals: alt } }, { mimeType: { equals: "image/jpeg" } }] },
    })
    let mediaId = existing.docs[0]?.id
    if (!mediaId) {
      const { bytes, photographer } = await pexelsPhoto(c.pexelsId)
      const dir = await fs.mkdtemp(path.join(os.tmpdir(), "admobi-cover-"))
      const file = path.join(dir, `${c.slug}-cover.jpg`)
      await fs.writeFile(file, await renderCover(bytes, c))
      const media = await payload.create({
        collection: "media",
        data: { alt, caption: `Photo: ${photographer} / Pexels` },
        filePath: file,
      })
      await fs.rm(dir, { recursive: true, force: true })
      mediaId = media.id
    }

    await payload.update({
      collection: "blog-posts",
      id: post.id,
      data: { featuredImage: mediaId, _status: "published" },
      draft: false,
    })
    console.log(`cover updated: ${c.slug}`)
  }
  process.exit(0)
}

run().catch((error) => {
  console.error(error)
  process.exit(1)
})
