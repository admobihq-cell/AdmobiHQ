/**
 * Sample case studies for local testing: DEV DATABASE ONLY.
 *
 * Refuses to run against the production database (the host in .env.production.local)
 * or in a production environment, so these stories can never reach admobihq.com.
 * The brands, people and numbers are made up.
 *
 * Usage (from apps/web):
 *   npm run seed:case-studies:dev            # create or refresh the samples
 *   npm run seed:case-studies:dev -- --remove # delete them again
 */

import "../lib/load-env.ts"

import { existsSync, readFileSync } from "node:fs"
import fs from "node:fs/promises"
import os from "node:os"
import path from "node:path"
import { fileURLToPath } from "node:url"

import { parse } from "dotenv"
import type { Payload } from "payload"
import sharp from "sharp"

import { prodDatabaseRefusal } from "@/lib/dev-only-database"
import { getPayloadClient } from "@/lib/payload/get-payload"
import type { CaseStudy } from "@/payload-types"

/** Every sample slug starts with this, so samples are easy to spot in /admin. */
const SAMPLE_PREFIX = "dev-sample-"

const webRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..")

function prodDatabaseUrl(): string | undefined {
  const file = path.join(webRoot, ".env.production.local")
  if (!existsSync(file)) return undefined
  const vars = parse(readFileSync(file))
  return vars.DATABASE_URL ?? vars.POSTGRES_URL ?? vars.POSTGRES_PRISMA_URL
}

function rich(...paragraphs: string[]) {
  return {
    root: {
      type: "root",
      format: "",
      indent: 0,
      version: 1,
      direction: "ltr",
      children: paragraphs.map((text) => ({
        type: "paragraph",
        format: "",
        indent: 0,
        version: 1,
        direction: "ltr",
        textFormat: 0,
        children: [{ type: "text", text, format: 0, style: "", mode: "normal", detail: 0, version: 1 }],
      })),
    },
  } as unknown as CaseStudy["brief"]
}

type Sample = Omit<CaseStudy, "id" | "updatedAt" | "createdAt" | "coverImage" | "logo" | "gallery"> & {
  cover: { label: string; color: string }
  logoLabel?: string
  galleryLabels?: string[]
}

const SAMPLES: Sample[] = [
  {
    slug: `${SAMPLE_PREFIX}weekend-showroom`,
    title: "Filling the weekend showroom from Westlands to Karen",
    summary: "A three-week taxi-top flight around two Nairobi showrooms, timed to Friday-to-Sunday traffic.",
    brandName: "Mvule Home (sample)",
    logoLabel: "MVULE",
    clientDescriptor: "Furniture retail",
    industry: "retail",
    cover: { label: "Taxi-top · Westlands", color: "#7c2d12" },
    galleryLabels: ["Creative A", "Creative B"],
    flightStart: "2026-11-04T09:00:00.000Z",
    flightEnd: "2026-11-24T09:00:00.000Z",
    format: "taxi_top",
    vehicles: 40,
    markets: "Nairobi",
    playsCounted: 48210,
    screenHours: 402,
    impressions: { low: 900000, likely: 1200000, high: 1500000 },
    zones: [
      { zone: "Westlands", plays: 14020 },
      { zone: "CBD", plays: 12880 },
      { zone: "Kilimani", plays: 11900 },
      { zone: "Karen", plays: 9410 },
    ],
    statsSource: "Admobi proof-of-play records",
    statsCheckedOn: "2026-12-12T09:00:00.000Z",
    brief: rich("Mvule wanted more weekend visits to its Westlands and Karen showrooms ahead of the December sale."),
    whatWeRan: rich("A 10-second sale creative on 40 taxi-top screens, Friday afternoon to Sunday evening, weighted to the roads around both showrooms."),
    quote: { text: "We could see exactly where our ad ran, every single day.", name: "Wanjiru K. (sample)", role: "Marketing lead" },
    howWeMeasured:
      "Plays and hours on screen are counted from the vehicles' play records. Impressions are an estimate modelled from traffic data, shown as a likely figure with a low to high range; they are not counted. Plays count plays, not people.",
    publishedAt: "2026-12-14T09:00:00.000Z",
  },
  {
    slug: `${SAMPLE_PREFIX}rush-hour-loan`,
    title: "Launching a mobile loan in the CBD rush hour",
    summary: "Six weeks of morning and evening rush-hour plays for a loan launch, with no audience estimate shown.",
    clientDescriptor: "A Nairobi bank",
    industry: "finance",
    cover: { label: "Taxi-top · CBD rush hour", color: "#1e3a8a" },
    flightStart: "2026-10-01T09:00:00.000Z",
    flightEnd: "2026-11-11T09:00:00.000Z",
    format: "taxi_top",
    markets: "Nairobi, Mombasa",
    playsCounted: 112900,
    statsSource: "Admobi proof-of-play records",
    statsCheckedOn: "2026-11-20T09:00:00.000Z",
    brief: rich("The bank wanted its new mobile loan seen by commuters in the first week of launch."),
    whatWeRan: rich("Two 8-second creatives in the 6–9am and 4–8pm windows only."),
    howWeMeasured: "Plays are counted from the vehicles' play records. No audience estimate was modelled for this flight.",
    publishedAt: "2026-12-05T09:00:00.000Z",
  },
  {
    slug: `${SAMPLE_PREFIX}lunch-hour-delivery`,
    title: "Lunch-hour reach in the estates on delivery bikes",
    summary: "A two-week delivery-bike flight for a quick-service restaurant, counted in hours on screen.",
    brandName: "Chapo Express (sample)",
    clientDescriptor: "Quick-service restaurant",
    industry: "fmcg",
    cover: { label: "Delivery bike · Kilimani", color: "#065f46" },
    flightStart: "2026-11-15T09:00:00.000Z",
    flightEnd: "2026-11-28T09:00:00.000Z",
    format: "delivery_bike",
    vehicles: 25,
    markets: "Nairobi",
    playsCounted: 9620,
    screenHours: 138,
    zones: [{ zone: "Kilimani", plays: 9620 }],
    statsSource: "Admobi proof-of-play records",
    statsCheckedOn: "2026-12-02T09:00:00.000Z",
    brief: rich("Chapo Express wanted lunchtime orders up in Kilimani."),
    whatWeRan: rich("Delivery-bike enclosures running a menu creative from 11am to 2pm on weekdays."),
    howWeMeasured: "Plays and hours on screen are counted from the vehicles' play records.",
    publishedAt: "2026-12-08T09:00:00.000Z",
  },
  {
    slug: `${SAMPLE_PREFIX}long-title-stress-test`,
    title:
      "A deliberately long case study title to check wrapping on the list and story pages when an editor writes far more than they should",
    summary:
      "Edge cases on purpose: a long title, a long brand name, both formats, many markets and a short one-day flight. Use it to check nothing overflows on a phone.",
    brandName: "The Extremely Long Brand Name Holdings Group of East Africa (sample)",
    clientDescriptor: "Telecom",
    industry: "telecom",
    cover: { label: "Taxi-top + bike", color: "#4c1d95" },
    flightStart: "2026-12-01T09:00:00.000Z",
    flightEnd: "2026-12-01T09:00:00.000Z",
    format: "both",
    vehicles: 1200,
    markets: "Nairobi, Mombasa, Kisumu, Nakuru, Eldoret, Thika",
    playsCounted: 1234567,
    impressions: { low: 10000000, likely: 12500000, high: 15000000 },
    statsSource: "Admobi proof-of-play records",
    statsCheckedOn: "2026-12-03T09:00:00.000Z",
    brief: rich("Sample brief."),
    whatWeRan: rich("Sample creative."),
    quote: { text: "Sample quote with no role.", name: "Sample Person" },
    howWeMeasured: "Plays are counted. Impressions are estimated, shown as a range.",
    publishedAt: "2026-11-30T09:00:00.000Z",
  },
]

async function placeholderImage(payload: Payload, label: string, color: string, width: number, height: number) {
  const alt = `Sample image: ${label}`
  const existing = await payload.find({ collection: "media", limit: 1, where: { alt: { equals: alt } } })
  if (existing.docs[0]) return existing.docs[0].id

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}">
  <rect width="100%" height="100%" fill="${color}"/>
  <text x="50%" y="50%" fill="#ffffff" font-family="system-ui, sans-serif" font-size="${Math.round(height / 9)}" text-anchor="middle" dominant-baseline="middle">${label.replace(/&/g, "&amp;").replace(/</g, "&lt;")}</text>
  <text x="50%" y="88%" fill="#ffffff" fill-opacity="0.7" font-family="system-ui, sans-serif" font-size="${Math.round(height / 20)}" text-anchor="middle">SAMPLE · DEV ONLY</text>
</svg>`
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "admobi-case-study-"))
  const filePath = path.join(dir, `dev-sample-${label.toLowerCase().replace(/[^a-z0-9]+/g, "-")}.png`)
  await sharp(Buffer.from(svg)).png().toFile(filePath)
  const media = await payload.create({ collection: "media", data: { alt }, filePath })
  await fs.rm(dir, { recursive: true, force: true })
  return media.id
}

async function upsert(payload: Payload, sample: Sample) {
  const { cover, logoLabel, galleryLabels, ...fields } = sample
  const data = {
    ...fields,
    coverImage: await placeholderImage(payload, cover.label, cover.color, 1600, 900),
    logo: logoLabel ? await placeholderImage(payload, logoLabel, "#111827", 400, 200) : null,
    gallery: await Promise.all(
      (galleryLabels ?? []).map(async (label) => ({ image: await placeholderImage(payload, label, cover.color, 1200, 900) })),
    ),
    _status: "published" as const,
  }

  const existing = await payload.find({ collection: "case-studies", limit: 1, where: { slug: { equals: sample.slug } } })
  if (existing.docs[0]) {
    await payload.update({ collection: "case-studies", id: existing.docs[0].id, data, draft: false })
  } else {
    await payload.create({ collection: "case-studies", data, draft: false })
  }
  console.log(`  /case-studies/${sample.slug}`)
}

async function main() {
  const refusal = prodDatabaseRefusal({
    databaseUrl: process.env.DATABASE_URL,
    prodDatabaseUrl: prodDatabaseUrl(),
    env: process.env,
  })
  if (refusal) {
    console.error(refusal)
    process.exit(1)
  }

  const payload = await getPayloadClient()

  if (process.argv.includes("--remove")) {
    // Exact slugs only: never a pattern that could match a real story.
    const { docs } = await payload.delete({
      collection: "case-studies",
      where: { slug: { in: SAMPLES.map((sample) => sample.slug) } },
    })
    console.log(`Removed ${docs.length} sample case studies.`)
  } else {
    console.log("Sample case studies (dev only):")
    for (const sample of SAMPLES) {
      await upsert(payload, sample)
    }
    console.log(`Seeded ${SAMPLES.length}. Remove with: npm run seed:case-studies:dev -- --remove`)
  }
  process.exit(0)
}

main().catch((error) => {
  console.error(error)
  process.exit(1)
})
