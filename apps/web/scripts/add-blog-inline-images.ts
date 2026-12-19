/**
 * Add inline photos to the body of the original seven blog posts.
 *
 * Inserts Lexical `upload` nodes after the paragraph that follows the 2nd and
 * 4th H2 (or the last available H2 for shorter posts). Only `body` is written.
 * Skips any post whose body already contains an upload node, so it is safe to
 * re-run and will not stack images.
 *
 * Usage (from repo root):
 *   npm run blog:inline-images -w web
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

type Photo = { id: number; alt: string }

const IMAGES: Record<string, Photo[]> = {
  "traditional-ooh-vs-moving-led-taxi-tops-kenya": [
    { id: 14780175, alt: "Traffic on a city street at night with light trails and bright screens" },
    { id: 12689746, alt: "A yellow taxi cab driving through a city street at night" },
  ],
  "planning-nairobi-taxi-top-campaign-corridors": [
    { id: 30908923, alt: "Busy urban street in Nairobi with matatus, trucks and shops" },
    { id: 37993590, alt: "Busy Nairobi street and architecture scene" },
  ],
  "gps-proof-of-play-outdoor-advertising-kenya": [
    { id: 8824105, alt: "A person holding a smartphone showing a city map" },
    { id: 577210, alt: "A laptop showing an analytics dashboard with charts" },
  ],
  "delivery-bike-ooh-lunch-hour-estates-nairobi": [
    { id: 33411898, alt: "A courier riding a motorcycle with a delivery box through the city" },
    { id: 13311393, alt: "A rider on a motorcycle moving along a city road" },
  ],
  "cost-of-taxi-top-led-advertising-nairobi": [
    { id: 4386325, alt: "A calculator and notebook used to plan an advertising budget" },
    { id: 10154857, alt: "Vehicles moving along a highway into Nairobi" },
  ],
  "sme-first-ooh-campaign-nairobi-guide": [
    { id: 40982024, alt: "A small shop owner at a market stall" },
    { id: 8475172, alt: "A smiling shopkeeper holding a crate of oranges" },
  ],
  "how-admobi-driver-partner-network-works": [
    { id: 5834947, alt: "A taxi driver's hands on the steering wheel" },
    { id: 33472489, alt: "A driver at the wheel of a taxi in the city" },
  ],
}

async function ensurePhoto(
  payload: Awaited<ReturnType<typeof getPayloadClient>>,
  photo: Photo,
) {
  const existing = await payload.find({
    collection: "media",
    limit: 1,
    where: { alt: { equals: photo.alt } },
  })
  if (existing.docs[0]) return existing.docs[0].id

  const key = process.env.API_KEY_PEXELS?.trim()
  if (!key) throw new Error("API_KEY_PEXELS is not set")
  const res = await fetch(`https://api.pexels.com/v1/photos/${photo.id}`, {
    headers: { Authorization: key },
  })
  if (!res.ok) throw new Error(`Pexels photo ${photo.id}: ${res.status}`)
  const j = (await res.json()) as { photographer: string; src: { large2x: string } }
  const bytes = Buffer.from(await (await fetch(j.src.large2x)).arrayBuffer())
  const jpg = await sharp(bytes)
    .resize({ width: 1600, withoutEnlargement: true })
    .jpeg({ quality: 82, mozjpeg: true })
    .toBuffer()

  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "admobi-inline-"))
  const file = path.join(dir, `pexels-${photo.id}.jpg`)
  await fs.writeFile(file, jpg)
  const media = await payload.create({
    collection: "media",
    data: { alt: photo.alt, caption: `Photo: ${j.photographer} / Pexels` },
    filePath: file,
  })
  await fs.rm(dir, { recursive: true, force: true })
  return media.id
}

type LexNode = { type: string; [key: string]: unknown }

function uploadNode(mediaId: number | string, photoId: number): LexNode {
  return {
    type: "upload",
    version: 3,
    format: "",
    id: `img-${photoId}`,
    relationTo: "media",
    value: mediaId,
    fields: null,
  }
}

async function run() {
  if (!process.env.DATABASE_URL?.trim() || !process.env.PAYLOAD_SECRET?.trim()) {
    console.error("Set DATABASE_URL and PAYLOAD_SECRET first.")
    process.exit(1)
  }
  const payload = await getPayloadClient()

  for (const [slug, photos] of Object.entries(IMAGES)) {
    const found = await payload.find({
      collection: "blog-posts",
      limit: 1,
      draft: false,
      depth: 0,
      where: { slug: { equals: slug } },
    })
    const post = found.docs[0]
    if (!post) {
      console.log(`skip (not found): ${slug}`)
      continue
    }

    const body = post.body as unknown as { root: { children: LexNode[] } }
    const children = body.root.children
    if (children.some((n) => n.type === "upload")) {
      console.log(`skip (already has images): ${slug}`)
      continue
    }

    const h2Indexes = children
      .map((n, i) => (n.type === "heading" && n.tag === "h2" ? i : -1))
      .filter((i) => i >= 0)
    if (h2Indexes.length < 2) {
      console.log(`skip (too few sections): ${slug}`)
      continue
    }

    // Anchor after the paragraph following the 2nd H2, and the 4th (or last) H2.
    const anchors = [
      h2Indexes[1]! + 1,
      h2Indexes[Math.min(3, h2Indexes.length - 1)]! + 1,
    ]
    const uniqueAnchors = [...new Set(anchors)].slice(0, photos.length)

    const nodes = await Promise.all(
      photos.slice(0, uniqueAnchors.length).map(async (p) => uploadNode(await ensurePhoto(payload, p), p.id)),
    )

    // Insert from the back so earlier indexes stay valid.
    const next = [...children]
    for (let k = uniqueAnchors.length - 1; k >= 0; k--) {
      next.splice(uniqueAnchors[k]! + 1, 0, nodes[k]!)
    }

    await payload.update({
      collection: "blog-posts",
      id: post.id,
      data: { body: { ...body, root: { ...body.root, children: next } } as never, _status: "published" },
      draft: false,
    })
    console.log(`inline images added (${nodes.length}): ${slug}`)
  }
  process.exit(0)
}

run().catch((error) => {
  console.error(error)
  process.exit(1)
})
