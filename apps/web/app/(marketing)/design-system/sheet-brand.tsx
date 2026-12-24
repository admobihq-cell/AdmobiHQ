import { Download } from "lucide-react"

import { BRAND_CREAM, BRAND_OG_DARK, BRAND_TERRA } from "@workspace/ui/brand/constants"
import {
  ROUTE_SIGNAL_NODES,
  ROUTE_SIGNAL_PATH,
  ROUTE_SIGNAL_STROKE_WIDTH,
  ROUTE_SIGNAL_VIEWBOX,
} from "@workspace/ui/brand/geometry"

import { Sheet, Block } from "./sheet-shell"
import { Spec } from "./spec"

const BRAND_COLORS = [
  { name: "Terra", value: BRAND_TERRA },
  { name: "Cream", value: BRAND_CREAM },
  { name: "OG dark", value: BRAND_OG_DARK },
]

// The artwork's own colors, a touch brighter than the interface's Terra.
const LOGO_COLORS = [
  { name: "Logo terracotta", value: "#A84B2F" },
  { name: "Terracotta on dark", value: "#C7613F" },
  { name: "Ink", value: "#1C1A17" },
  { name: "Ivory", value: "#F1E9DF" },
]
const [TERRACOTTA, , INK] = LOGO_COLORS.map((c) => c.value)

const file = (name: string) => `/brand/logos/admobi-${name}`

/** `ratio` is width over height; `min` is the smallest width in px that still reads. */
const LOGOS = [
  {
    name: "Horizontal",
    src: "horizontal-color-on-light",
    png: "2400px",
    ratio: 6.52,
    width: 240,
    min: 100,
    use: "Start here. Website headers, documents, invoices, email signatures, vehicle branding.",
    avoid: "Narrow or square spaces. Use the stacked logo there.",
  },
  {
    name: "Stacked",
    src: "stacked-color-on-light",
    png: "2400px",
    ratio: 1.8,
    width: 140,
    min: 72,
    use: "Tall or square spaces: splash screens, posters, T-shirts, roll-up banners.",
    avoid: "Headers and toolbars, where it ends up too small.",
  },
  {
    name: "Signmark",
    src: "signmark-terracotta",
    png: "2400px",
    ratio: 1.83,
    width: 130,
    min: 24,
    use: "Where people already know it's us: inside our apps, loading screens, patterns, next to our name.",
    avoid: "A first introduction. New people need to see the name.",
  },
  {
    name: "Wordmark",
    src: "wordmark-ink",
    png: "2400px",
    ratio: 4.46,
    width: 190,
    min: 56,
    use: "Beside a signmark that is already on show, or in a row of partner logos.",
    avoid: "On its own when the horizontal logo would fit.",
  },
  {
    name: "App icon",
    src: "icon-light-rounded",
    png: "1024px",
    ratio: 1,
    width: 96,
    min: 32,
    use: "App listings and profile pictures. Upload the square files from the pack; the store rounds them.",
    avoid: "As a logo on a page or document.",
  },
  {
    name: "Favicon",
    src: "favicon",
    png: "512px",
    ratio: 1,
    width: 72,
    min: 16,
    use: "Browser tabs and bookmarks. The mark fills more of the tile, so it holds up when tiny.",
    avoid: "Anything larger than 48px. Use the app icon.",
  },
]

const BACKGROUNDS = [
  { on: "White or pale", src: "horizontal-color-on-light", bg: BRAND_CREAM, ink: INK, note: "Color on light" },
  { on: "Dark", src: "horizontal-color-on-dark", bg: BRAND_OG_DARK, ink: "#fff", note: "Color on dark" },
  { on: "Terracotta, or a photo", src: "horizontal-white", bg: TERRACOTTA, ink: "#fff", note: "White" },
  { on: "One-color print, stamps, engraving", src: "horizontal-black", bg: "#fff", ink: "#000", note: "Black" },
]

const MISTAKES = [
  { label: "Don't stretch or squash it", src: "horizontal-color-on-light", bg: BRAND_CREAM, style: { transform: "scaleY(1.9)" } },
  { label: "Don't tilt it", src: "horizontal-color-on-light", bg: BRAND_CREAM, style: { transform: "rotate(-14deg)" } },
  { label: "Don't change its colors", src: "horizontal-color-on-light", bg: BRAND_CREAM, style: { filter: "hue-rotate(190deg) saturate(2)" } },
  { label: "Don't put the light version on dark", src: "horizontal-color-on-light", bg: BRAND_OG_DARK, style: {} },
]

function LogoImage({ src, ratio, width, alt = "", style }: { src: string; ratio: number; width: number; alt?: string; style?: React.CSSProperties }) {
  return (
    // Vector files: next/image has nothing to resize.
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={`${file(src)}.svg`}
      alt={alt}
      width={width}
      height={Math.round(width / ratio)}
      className="h-auto max-w-full"
      style={{ width, ...style }}
    />
  )
}

const fileLink =
  "rounded-sm font-medium text-foreground underline underline-offset-4 hover:text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"

function Swatches({ colors, className }: { colors: { name: string; value: string }[]; className: string }) {
  return (
    <div className={`grid gap-3 ${className}`}>
      {colors.map((c) => (
        <div key={c.name} className="overflow-hidden rounded-lg border border-border">
          <div className="h-14" style={{ background: c.value }} />
          <div className="border-t border-border p-1">
            <p className="px-1.5 pt-1 text-sm font-medium text-foreground">{c.name}</p>
            <Spec name="hex" value={c.value} />
          </div>
        </div>
      ))}
    </div>
  )
}

export function SheetBrand() {
  return (
    <Sheet
      id="sheet-brand"
      index="06"
      title="Logo"
      meta="public/brand/logos"
      lead={
        <>
          A ring, a route and a stop: a signal that moves through the city.
          Use the horizontal logo unless the space rules it out, and always
          place a file from here rather than retyping the name.
        </>
      }
    >
      <div className="flex flex-col gap-10">
        <Block label="Which logo to use">
          <ul className="grid gap-4 sm:grid-cols-2">
            {LOGOS.map((logo) => (
              <li key={logo.name} className="flex flex-col overflow-hidden rounded-lg border border-border">
                <div className="flex h-44 items-center justify-center p-6" style={{ background: logo.name === "App icon" ? "#E6E0D6" : BRAND_CREAM }}>
                  <LogoImage {...logo} alt={`Admobi ${logo.name.toLowerCase()}`} />
                </div>
                <div className="flex flex-1 flex-col gap-2 border-t border-border p-4 text-sm">
                  <h3 className="font-heading text-base font-semibold text-foreground">{logo.name}</h3>
                  <p className="text-foreground">{logo.use}</p>
                  <p className="text-muted-foreground">
                    <span className="font-medium">Not for:</span> {logo.avoid}
                  </p>
                  <p className="mt-auto flex flex-wrap items-center gap-x-4 gap-y-1 pt-2">
                    <a className={fileLink} href={`${file(logo.src)}.svg`} download aria-label={`${logo.name} SVG`}>
                      SVG
                    </a>
                    <a className={fileLink} href={`${file(logo.src)}-${logo.png}.png`} download aria-label={`${logo.name} PNG`}>
                      PNG
                    </a>
                    <span className="ml-auto text-muted-foreground">Smallest width {logo.min}px</span>
                  </p>
                </div>
              </li>
            ))}
          </ul>
        </Block>

        <Block label="Which version for the background">
          <ul className="grid gap-4 sm:grid-cols-2">
            {BACKGROUNDS.map((b) => (
              <li key={b.on} className="overflow-hidden rounded-lg border border-border">
                <div className="flex h-32 items-center justify-center p-6" style={{ background: b.bg }}>
                  <LogoImage src={b.src} ratio={6.52} width={200} />
                </div>
                <div className="flex items-baseline justify-between gap-3 border-t border-border p-3 text-sm">
                  <p>
                    <span className="font-medium text-foreground">{b.on}</span>
                    <span className="block text-muted-foreground">{b.note}</span>
                  </p>
                  <a className={fileLink} href={`${file(b.src)}.svg`} download aria-label={`${b.note} SVG`}>
                    SVG
                  </a>
                </div>
              </li>
            ))}
          </ul>
        </Block>

        <div className="grid gap-10 lg:grid-cols-2 lg:gap-4">
          <Block label="Clear space">
            <div className="flex h-44 items-center justify-center rounded-lg border border-border" style={{ background: BRAND_CREAM }}>
              {/* The ring is 9.3% of the logo's width. */}
              <div className="border border-dashed p-[21px]" style={{ borderColor: TERRACOTTA }}>
                <LogoImage src="horizontal-color-on-light" ratio={6.52} width={226} />
              </div>
            </div>
            <p className="mt-3 text-sm text-muted-foreground">
              Keep the width of the ring empty on every side. No text, edges or other logos inside it.
            </p>
          </Block>
          <Block label="Smallest sizes, shown at real size">
            <div className="flex h-44 flex-wrap content-center items-center justify-center gap-x-6 gap-y-5 rounded-lg border border-border px-4" style={{ background: BRAND_CREAM }}>
              {LOGOS.map((logo) => (
                <LogoImage key={logo.name} {...logo} width={logo.min} />
              ))}
            </div>
            <p className="mt-3 text-sm text-muted-foreground">
              Smaller than this, the gaps in the route close up. Switch to the signmark, then the favicon.
            </p>
          </Block>
        </div>

        <Block label="Mistakes to avoid">
          <ul className="grid grid-cols-2 gap-4 lg:grid-cols-4">
            {MISTAKES.map((m) => (
              <li key={m.label}>
                <div className="flex h-28 items-center justify-center overflow-hidden rounded-lg border border-border p-4" style={{ background: m.bg }}>
                  <LogoImage src={m.src} ratio={6.52} width={120} style={m.style} />
                </div>
                <p className="mt-2 text-sm text-foreground">{m.label}</p>
              </li>
            ))}
          </ul>
        </Block>

        <Block label="Everything in one download">
          <div className="flex flex-col gap-4 rounded-lg border border-border p-5 sm:flex-row sm:items-center sm:justify-between">
            <p className="max-w-[52ch] text-sm text-muted-foreground">
              Every logo and color version, plus square app icons, profile pictures and covers. Use SVG on screens, PDF
              for printers, and PNG for documents and WhatsApp.
            </p>
            <a
              href={file("logo-pack.zip")}
              download
              className="inline-flex h-10 shrink-0 items-center justify-center gap-2 rounded-lg bg-primary px-4 text-sm font-medium text-primary-foreground transition-opacity hover:opacity-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
            >
              <Download aria-hidden className="size-4" />
              Download logo pack
            </a>
          </div>
        </Block>

        <Block label="Logo colors">
          <Swatches colors={LOGO_COLORS} className="grid-cols-2 lg:grid-cols-4" />
        </Block>

        <Block label="Route line (illustrations only, not the logo)">
          <div className="rounded-lg border border-border p-4">
            <Spec
              name="viewBox"
              value={`0 0 ${ROUTE_SIGNAL_VIEWBOX.width} ${ROUTE_SIGNAL_VIEWBOX.height}`}
            />
            <Spec name="path" value={ROUTE_SIGNAL_PATH} />
            <Spec name="stroke-width" value={String(ROUTE_SIGNAL_STROKE_WIDTH)} />
            <Spec
              name="nodes"
              value={`r ${ROUTE_SIGNAL_NODES[0]?.r} · ${ROUTE_SIGNAL_NODES.length} points`}
            />
          </div>
        </Block>

        <Block label="Interface brand colors">
          <Swatches colors={BRAND_COLORS} className="grid-cols-3" />
        </Block>

        <Block label="Reference board — public/brand/admobi-brand-kit.png">
          <div className="overflow-hidden rounded-lg border border-border">
            {/* Plain img, not next/image: a flat 3x3 reference board gets nothing from responsive
                srcset generation, and it's simpler to guarantee loads than debug the optimizer. */}
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src="/brand/admobi-brand-kit.png"
              alt="Admobi brand kit: logo, construction, palette, type, and application reference"
              width={1536}
              height={1024}
              loading="eager"
              className="h-auto w-full"
            />
          </div>
        </Block>
      </div>
    </Sheet>
  )
}
