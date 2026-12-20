/**
 * Seed blog posts (with generated cover art) into Payload.
 *
 * Usage (from repo root):
 *   npm run seed:blog -w web
 *   npm run seed:blog:ci -w web   # CI / env from process (no .env.local file)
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

type SeedPost = {
  slug: string
  title: string
  excerpt: string
  topic: BlogTopic
  featured: boolean
  publishedAt: string
  authorName: string
  authorRole: string
  seoTitle: string
  seoDescription: string
  cover: {
    alt: string
    badge: string
    headline: [string, string]
    subtitle: string
    filename: string
  }
  body: SerializedEditorState
}

function textNode(text: string) {
  return {
    type: "text",
    text,
    detail: 0,
    format: 0,
    mode: "normal",
    style: "",
    version: 1,
  }
}

/** Internal link (same tab), same node shape as scripts/seed-blog-industry.ts. */
function linkNode(text: string, url: string) {
  return {
    type: "link",
    children: [textNode(text)],
    direction: "ltr",
    format: "",
    indent: 0,
    version: 3,
    fields: { linkType: "custom", newTab: false, url },
  }
}

function paragraph(...parts: Array<string | { text: string; href: string }>) {
  return {
    type: "paragraph",
    children: parts.map((p) => (typeof p === "string" ? textNode(p) : linkNode(p.text, p.href))),
    direction: "ltr",
    format: "",
    indent: 0,
    textFormat: 0,
    version: 1,
  }
}

function heading(text: string, tag: "h2" | "h3") {
  return {
    type: "heading",
    tag,
    children: [textNode(text)],
    direction: "ltr",
    format: "",
    indent: 0,
    textFormat: 0,
    version: 1,
  }
}

function richText(
  ...blocks: Array<ReturnType<typeof paragraph> | ReturnType<typeof heading>>
): SerializedEditorState {
  return {
    root: {
      type: "root",
      children: blocks,
      direction: "ltr",
      format: "",
      indent: 0,
      version: 1,
    },
  }
}

const SEED_POSTS: SeedPost[] = [
  {
    slug: "traditional-ooh-vs-moving-led-taxi-tops-kenya",
    title: "Billboards, radio and print vs moving LED taxi tops in Kenya",
    excerpt:
      "How static billboards, broadcast, and print compare to geo-targeted taxi-top LED and delivery bike OOH in Nairobi, mobility, proof, and minimum flights.",
    topic: "ooh",
    featured: true,
    publishedAt: "2026-06-01T09:00:00.000Z",
    authorName: "Admobi editorial",
    authorRole: "OOH & campaigns",
    seoTitle: "Billboard vs taxi-top LED advertising in Kenya | Admobi Blog",
    seoDescription:
      "Compare static billboards, radio, print, and social with geo-targeted taxi-top LED and delivery bike OOH in Nairobi, targeting, proof-of-play, and flight length.",
    cover: {
      alt: "Illustrated cover: Traditional OOH versus moving LED taxi-top advertising in Nairobi",
      badge: "ADMOBI BLOG",
      headline: ["Traditional OOH vs", "moving LED taxi tops"],
      subtitle: "Nairobi advertiser guide",
      filename: "traditional-ooh-comparison-cover.png",
    },
    body: richText(
      paragraph(
        "Kenyan advertisers still spread budget across channels that were built for a different media landscape: fixed roadside boards, broadcast slots, and print runs that cannot follow where Nairobi actually moves. Moving LED taxi tops and geo-scheduled delivery bike enclosures are not a replacement for every line item, they answer a specific gap: reach that travels with traffic, proof that plays happened, and flights short enough to test before you commit a quarter.",
      ),
      heading("What we mean by “traditional” channels", "h2"),
      paragraph(
        "In this guide, “traditional” means formats that do not move with the audience or do not report plays at route level: static billboards, radio and TV spots, newspaper and magazine placements, flyers, and unlit roadside panels. We compare them fairly on planning, targeting, proof, and minimum flight length, without ranking brands or vendors.",
      ),
      heading("Static billboards and unlit roadside panels", "h2"),
      paragraph(
        "A static board owns one sight line. That is powerful when your audience truly lives on that road, but Nairobi commutes cut across CBD arterials, estates, and junctions that no single board can cover. Booking is often tied to multi-week minimums, creative is fixed for the flight, and measurement usually stops at installation photos plus traffic estimates rather than verified plays on your schedule.",
      ),
      paragraph(
        "Admobi taxi-top LED units ride above congestion sight lines and follow corridor traffic. You book corridors and time windows, not a single postcode. GPS-verified proof-of-play shows when and where creatives ran, useful when procurement asks for evidence beyond a site photo.",
      ),
      heading("Radio and television", "h2"),
      paragraph(
        "Broadcast still builds fame and audio recall at scale. The trade-off is audience fragmentation and limited geographic precision: a Nairobi FM buy may wash across counties you do not serve, and TV dayparts are expensive for short tests. There is no route-level log tying a spot to Thika Road versus Westlands.",
      ),
      paragraph(
        "Moving OOH complements broadcast rather than replacing it. Brands often use taxi-top flights to reinforce a radio or digital burst in specific corridors, same week, same message, verifiable outdoor presence where commuters are stuck in traffic.",
      ),
      heading("Print, flyers, and door drops", "h2"),
      paragraph(
        "Print is tangible and trusted for coupons, tariffs, and local language. Production lead times and distribution control vary by vendor; proof is circulation-based, not GPS. Flyers work for hyper-local handoffs but do not scale corridor reach without heavy staffing.",
      ),
      paragraph(
        "Digital OOH on taxis and delivery bikes keeps motion and schedule control: creative can be trafficked centrally, swapped per agreement, and reported like other performance media, without guessing how many leaflets survived the rain.",
      ),
      heading("Social and search (the “new traditional”)", "h2"),
      paragraph(
        "Paid social and search are default for performance marketers. They excel at click and conversion tracking but compete in auction noise; outdoor still delivers unavoidable presence in the physical world. The strongest Nairobi plans pair precision digital with OOH that can be geo- and time-targeted, not just bought as a city-wide package.",
      ),
      heading("Side-by-side: format traits that matter in Nairobi", "h2"),
      paragraph(
        "Static billboards: fixed location, board-level targeting, installation-based proof, often multi-week minimums. Radio/TV: national or regional reach, daypart targeting, ratings-based proof. Print/flyers: tactile, local, circulation-based proof. Admobi taxi-top LED: moves with traffic, corridor and time-window targeting, GPS proof-of-play, flights from one day where inventory allows. Admobi delivery bike enclosures: last-mile estates and lunch corridors, estate-cluster targeting, GPS proof-of-play, typically weekly books.",
      ),
      heading("When to lean on which channel", "h2"),
      paragraph(
        "Use static OOH when you have a landmark message and a board that truly dominates one commute. Use broadcast for audio identity and mass awareness. Use print when physical handoff matters. Use moving LED taxi tops when you need corridor coverage, short test flights, mid-campaign corridor shifts, or procurement-friendly play logs. Use delivery bike enclosures when lunch-hour estates and dispatch routes are the audience.",
      ),
      heading("How to run a short taxi-top test in Nairobi", "h2"),
      paragraph(
        "Share your corridors, dates, and creative format (video or static per the media kit). Admobi confirms inventory, runs creative QA, schedules plays by time window, and delivers GPS proof-of-play summaries after the flight. Taxi-top pricing starts at KES 160 for one screen showing your 10-second ad 20 times in a day, final pricing is confirmed per brief.",
      ),
      paragraph(
        "Ready to compare a moving LED flight against your current OOH line-up? Check ",
        { text: "taxi-top advertising rates", href: "/pricing" },
        ", then ",
        { text: "start a campaign brief", href: "/start-campaign" },
        " and we will model corridors against your goals.",
      ),
    ),
  },
  {
    slug: "planning-nairobi-taxi-top-campaign-corridors",
    title: "How to plan a taxi-top LED campaign by Nairobi corridor",
    excerpt:
      "A practical brief checklist for advertisers: corridors, time windows, creative specs, and what to expect before your first moving LED flight goes live.",
    topic: "campaigns",
    featured: true,
    publishedAt: "2026-06-08T08:00:00.000Z",
    authorName: "Admobi editorial",
    authorRole: "Campaign operations",
    seoTitle: "Plan a Nairobi taxi-top LED campaign by corridor | Admobi Blog",
    seoDescription:
      "Corridor planning, time windows, creative QA, and launch steps for geo-targeted taxi-top LED advertising in Nairobi.",
    cover: {
      alt: "Illustrated cover: Planning a Nairobi taxi-top LED campaign by traffic corridor",
      badge: "CAMPAIGNS",
      headline: ["Plan your Nairobi", "taxi-top flight"],
      subtitle: "Corridors, windows & creative QA",
      filename: "nairobi-corridor-planning-cover.png",
    },
    body: richText(
      paragraph(
        "A taxi-top LED flight works when the corridors match where your audience actually commutes, not when a map pin looks impressive on slide three. This guide walks through what to put in a brief so Admobi can confirm inventory, schedule plays, and deliver GPS proof-of-play without last-minute creative rework.",
      ),
      heading("Start with the outcome, not the format", "h2"),
      paragraph(
        "Are you supporting a product launch, a retail push in specific estates, a political or public-information window, or a always-on brand presence during peak commute? The answer shapes minimum flight length, number of corridors, and whether you pair taxi tops with delivery bike enclosures for lunch-hour estate reach.",
      ),
      heading("Choose corridors that match commute physics", "h2"),
      paragraph(
        "Nairobi campaigns usually cluster around CBD ingress and egress (Mombasa Road, Waiyaki Way, Thika Road, Langata Road), airport and hotel strips, and estate connectors where traffic stalls long enough for a six- to ten-second loop to register. List priority corridors in order; we will flag inventory gaps and suggest adjacent routes rather than over-promising coverage.",
      ),
      paragraph(
        "If your audience is office workers, bias morning and evening peaks. If you are chasing lunch-hour consideration near estates or industrial parks, say so, we may recommend delivery bike enclosures in parallel.",
      ),
      heading("Time windows matter as much as geography", "h2"),
      paragraph(
        "Plays can be weighted to weekday peaks, weekend afternoons, or event-specific days (payday weekends, school terms, holiday travel). Specify start and end dates plus daily windows in EAT. Short test flights, even a single corridor for one day, are viable where inventory allows, which is how many brands de-risk before a multi-week book.",
      ),
      heading("Creative: what to send and when", "h2"),
      paragraph(
        "Follow the media kit for resolution, safe zones, and file formats. LED taxi tops are bright; high-contrast layouts with a single message per loop outperform cluttered frames. Submit final assets early enough for QA: spelling, legibility at distance, and brand guidelines. Revisions after scheduling may shift start dates.",
      ),
      heading("What happens after you submit a brief", "h2"),
      paragraph(
        "We confirm corridor inventory and pricing, run creative QA, traffic the schedule, and monitor the fleet during the flight. After wrap, you receive GPS proof-of-play summaries aligned to your booked windows, useful for finance, agencies, and client reporting.",
      ),
      heading("Brief checklist (copy into your email)", "h2"),
      paragraph(
        "Company and contact; campaign objective; corridors in priority order; flight dates and daily time windows (EAT); creative format (static or video); landing URL or promo code if applicable; billing entity and PO requirements; any brand or category restrictions we should know about.",
      ),
      paragraph(
        "Ready to model a corridor plan? Price it in the ",
        { text: "campaign cost simulator", href: "/pricing" },
        ", then use the ",
        { text: "start-campaign flow", href: "/start-campaign" },
        " or request the media kit for specs.",
      ),
    ),
  },
  {
    slug: "gps-proof-of-play-outdoor-advertising-kenya",
    title: "What GPS proof-of-play means for outdoor advertising in Kenya",
    excerpt:
      "Why installation photos are not enough for procurement, and how route-level play logs make moving LED OOH accountable like digital media.",
    topic: "product",
    featured: false,
    publishedAt: "2026-06-12T10:00:00.000Z",
    authorName: "Admobi editorial",
    authorRole: "Product & operations",
    seoTitle: "GPS proof-of-play for outdoor advertising in Kenya | Admobi Blog",
    seoDescription:
      "How GPS-verified proof-of-play works for taxi-top LED and delivery bike OOH, what advertisers, agencies, and finance teams receive after a flight.",
    cover: {
      alt: "Illustrated cover: GPS proof-of-play for outdoor advertising in Kenya",
      badge: "PRODUCT",
      headline: ["GPS proof-of-play", "for Kenyan OOH"],
      subtitle: "Accountability beyond site photos",
      filename: "gps-proof-of-play-cover.png",
    },
    body: richText(
      paragraph(
        "Outdoor has historically been the hardest channel to audit: you pay for a board or a package, receive installation photography, and trust traffic models for the rest. Moving LED on taxis and delivery bikes changes the conversation because plays can be tied to time, route, and device, closer to how digital reports impressions.",
      ),
      heading("Proof-of-play vs proof-of-posting", "h2"),
      paragraph(
        "Proof-of-posting shows that a unit existed and a creative was mounted, important, but silent on whether your ad actually ran on schedule. Proof-of-play confirms that scheduled loops fired while the vehicle was on route during your booked window. For procurement teams under scrutiny, that distinction is the difference between “we bought media” and “we can show delivery.”",
      ),
      heading("What Admobi logs on a typical flight", "h2"),
      paragraph(
        "During a booked window, plays are associated with GPS traces from equipped units. Summaries align to your campaign dates, corridors, and time bands, not a single hero photo at one junction. You still get operational visibility (creative live, QA passed); the log is what you attach when finance asks whether the flight delivered.",
      ),
      heading("Who benefits inside your organisation", "h2"),
      paragraph(
        "Brand managers get confidence to shift budget mid-flight if a corridor under-delivers. Agencies can report to clients without defending modeled reach alone. Finance and procurement get artefacts that resemble digital delivery reports. Legal and compliance teams see timestamped evidence when claims or public-interest messaging must be demonstrable.",
      ),
      heading("Limits to set expectations fairly", "h2"),
      paragraph(
        "GPS proof describes delivery on moving inventory, not individual viewer attention. Weather, traffic incidents, and temporary road closures can reduce impressions on a given day without voiding the entire flight, we work with you on make-goods per contract. Proof complements creative strength; it does not replace it.",
      ),
      heading("How to request proof in your brief", "h2"),
      paragraph(
        "Ask for corridor-level summaries in your preferred format (CSV or PDF) and name the stakeholder who should receive them. If you need weekly splits for a multi-week book, say so up front so reporting is configured before day one.",
      ),
      paragraph(
        "Planning a flight that must stand up to audit? Include proof-of-play requirements in your campaign brief and we will align reporting to your procurement template.",
      ),
    ),
  },
  {
    slug: "delivery-bike-ooh-lunch-hour-estates-nairobi",
    title: "Delivery bike OOH: reaching Nairobi estates at lunch hour",
    excerpt:
      "When taxi-top corridors are not enough, how LED enclosures on delivery bikes put brand messages into estate loops and last-mile routes.",
    topic: "ooh",
    featured: false,
    publishedAt: "2026-06-15T07:30:00.000Z",
    authorName: "Admobi editorial",
    authorRole: "OOH & campaigns",
    seoTitle: "Delivery bike advertising for Nairobi estates | Admobi Blog",
    seoDescription:
      "LED delivery bike enclosures for estate and lunch-hour OOH in Nairobi, audiences, booking rhythm, and how they pair with taxi-top campaigns.",
    cover: {
      alt: "Illustrated cover: Delivery bike OOH for Nairobi estate and lunch-hour reach",
      badge: "OOH",
      headline: ["Delivery bike OOH", "for estate reach"],
      subtitle: "Lunch-hour Nairobi routes",
      filename: "delivery-bike-ooh-cover.png",
    },
    body: richText(
      paragraph(
        "Taxi-top LED excels on arterials where traffic stacks and sight lines are long. But many purchase decisions in Nairobi happen off the highway, estate roads, industrial lunch routes, and the last mile between hub and doorstep. Delivery bike enclosures carry your message into those loops without pretending a CBD board can see them.",
      ),
      heading("Who this format is for", "h2"),
      paragraph(
        "FMCG and QSR brands chasing lunch-hour consideration; telco and fintech promos aimed at estate residents; recruitment and gig-economy platforms visible to riders and pedestrians; political and civic messaging that must show presence at community level. If your brief says “estates” or “dispatch corridors,” bikes may fit better than taxis alone.",
      ),
      heading("How booking differs from taxi tops", "h2"),
      paragraph(
        "Delivery bike books are typically weekly and clustered by estate or dispatch zone rather than a single arterial name. Creative specs differ from taxi tops, check the media kit for enclosure dimensions and brightness. GPS proof-of-play applies the same way: you see delivery on route during booked windows, not just a photo of a mounted panel.",
      ),
      heading("Pairing bikes with taxi tops", "h2"),
      paragraph(
        "Strong Nairobi plans often layer formats: taxis for commute corridors and brand fame, bikes for estate depth during lunch and weekends. One brief can include both; scheduling and reporting stay separated so you can judge each line item on its own merits.",
      ),
      heading("Creative tips for enclosure legibility", "h2"),
      paragraph(
        "Shorter copy, bolder contrast, and one call to action per loop. Remember pedestrians and riders see the panel at close range and shallow angles, fine print that works on a billboard will not survive here.",
      ),
      heading("Next steps", "h2"),
      paragraph(
        "Share estate clusters, weekly dates, and creative assets. We confirm rider inventory, run QA, and deliver play summaries after the flight. Ask for combined modeling if you are also booking taxi-top corridors in the same campaign window.",
      ),
    ),
  },
  {
    slug: "cost-of-taxi-top-led-advertising-nairobi",
    title: "How much does taxi-top LED advertising cost in Nairobi?",
    excerpt:
      "Indicative KES pricing for taxi-top day bursts, weekly corridor books, and delivery bike flights, plus the factors that move a quote up or down.",
    topic: "insights",
    featured: false,
    publishedAt: "2026-06-19T09:00:00.000Z",
    authorName: "Admobi editorial",
    authorRole: "Campaign operations",
    seoTitle: "Taxi-top advertising cost and rates in Nairobi | Admobi Blog",
    seoDescription:
      "Indicative rates for taxi-top and delivery bike LED advertising in Nairobi: day bursts, weekly corridor books, and sustained flights, plus what changes a quote.",
    cover: {
      alt: "Illustrated cover: The cost of taxi-top LED advertising in Nairobi",
      badge: "INSIGHTS",
      headline: ["What taxi-top LED", "ads cost in Nairobi"],
      subtitle: "Indicative KES pricing guide",
      filename: "taxi-top-pricing-cover.png",
    },
    body: richText(
      paragraph(
        "The first question most Nairobi advertisers ask is not “does it work” but “what does it cost.” Moving LED media is still newer than billboards and radio, so there is less shared reference for budgeting. This guide walks through indicative starting prices and the variables that move a quote, so you can size a test flight before requesting a formal brief.",
      ),
      heading("Indicative starting prices", "h2"),
      paragraph(
        "Taxi-top screens are priced per play: KES 8 each time your 10-second ad shows on one screen in a Community zone. The smallest booking is KES 160, one screen for one day at 20 plays. For that you get 200 seconds of screen time spread across the day, a creative check before the first play, and a GPS proof-of-play log showing where and when each of the 20 plays ran. At the same settings, 10 screens for a week comes to KES 10,080 (10 to 49 screens get 10% off every play), and 20 screens for 28 days in Premium zones with a 15-second ad comes to KES 157,248.",
      ),
      paragraph(
        "Delivery bike enclosures are priced per side, per day, because a booked side carries only your ad for the whole flight: KES 1,400 per side per day in Community zones. The smallest bike booking is KES 1,400 for one side of one bike for one day, and 10 bikes with one side each for a week comes to KES 88,200 after the 10% volume discount.",
      ),
      paragraph(
        "Every figure here comes from the same rates as our pricing simulator: a 15-second ad costs 1.3 times a 10-second one (30 seconds 1.8 times, 60 seconds 2.5 times), Premium zones cost 1.5 times the base and Elite corridors 2 times, and you get 10% off from 10 screens and 20% off from 50. They are indicative: final pricing is confirmed per brief, corridor, and inventory availability.",
      ),
      heading("What moves a quote up or down", "h2"),
      paragraph(
        "Corridor count and competitiveness: high-demand arterials like Mombasa Road or Waiyaki Way during peak windows carry different inventory pressure than a single off-peak corridor. Flight length: every day is priced the same, so cost grows in step with the number of days, and a longer flight buys more plays and more proof rather than a cheaper day. Exclusivity: locking a category or corridor to your brand only adjusts the base rate. Creative complexity: video assets that need extra QA passes or multiple swap windows during the flight add coordination time versus a single static loop.",
      ),
      heading("Taxi-top vs delivery bike budgets", "h2"),
      paragraph(
        "Taxi-top corridors suit brand fame and commute-wide reach; a delivery bike side costs more per day than a 20-play taxi-top screen because it shows only your ad all day, and it targets tighter estate and dispatch clusters rather than an arterial. Brands chasing both commute visibility and estate-level depth often split budget across a taxi-top corridor book and a parallel bike flight rather than over-extending one format across every use case.",
      ),
      heading("How to size a first test", "h2"),
      paragraph(
        "If budget is the main unknown, start with one taxi-top screen for a day from KES 160, or a one-week bike flight in your priority estate cluster. Both are small enough to validate creative and corridor choice before committing to a monthly book, and both come with the same GPS proof-of-play reporting as larger flights.",
      ),
      paragraph(
        "Ready for a firm number? Run your plan through the ",
        { text: "taxi-top advertising rates simulator", href: "/pricing" },
        ", then request a brief-based quote. Indicative pricing above is a planning tool, not a booking price.",
      ),
    ),
  },
  {
    slug: "sme-first-ooh-campaign-nairobi-guide",
    title: "A small business guide to your first outdoor advertising campaign in Nairobi",
    excerpt:
      "Moving LED advertising is not just for national brands. How SMEs can test taxi-top or delivery bike OOH on a small budget before scaling.",
    topic: "campaigns",
    featured: false,
    publishedAt: "2026-06-22T08:00:00.000Z",
    authorName: "Admobi editorial",
    authorRole: "Campaign operations",
    seoTitle: "SME guide to outdoor advertising in Nairobi | Admobi Blog",
    seoDescription:
      "How small and medium businesses in Nairobi can test taxi-top or delivery bike LED advertising on a small budget, from single-corridor bursts to scaling up.",
    cover: {
      alt: "Illustrated cover: A small business guide to OOH advertising in Nairobi",
      badge: "CAMPAIGNS",
      headline: ["Your first OOH", "campaign, on a budget"],
      subtitle: "A small business guide",
      filename: "sme-first-campaign-cover.png",
    },
    body: richText(
      paragraph(
        "Outdoor advertising has a reputation for needing a national ad budget and a multi-week commitment. Moving LED changes that math: a single corridor, a single day, and one clear message is enough to learn whether taxi-top or delivery bike OOH belongs in your marketing mix, before you book anything bigger.",
      ),
      heading("Why moving LED suits smaller budgets", "h2"),
      paragraph(
        "Static billboards are typically sold in multi-week minimums and priced for citywide or landmark visibility. A taxi-top day burst is scoped to one corridor and one day where inventory allows, which means an SME can test a launch, a promotion, or a store opening without matching a national brand's flight length.",
      ),
      heading("Picking one corridor, not five", "h2"),
      paragraph(
        "The biggest budgeting mistake is spreading a small budget across too many corridors. If your customers are concentrated near one estate, market, or transport hub, put the full test budget on that single route and time window rather than diluting reach across the whole city. You can expand to adjacent corridors once you know the format converts.",
      ),
      heading("Matching format to what you sell", "h2"),
      paragraph(
        "A retail shop, salon, or restaurant with a local catchment often gets more from delivery bike enclosures circulating estate and lunch routes than from a CBD arterial taxi-top corridor built for commute-wide fame. A service or product with citywide appeal, or a launch that needs visible momentum, leans toward a taxi-top corridor during peak traffic. If you are unsure, describe your customer's daily route in the brief and we will recommend a format.",
      ),
      heading("Creative that works without a design team", "h2"),
      paragraph(
        "You do not need a full creative agency for a first test. One message, your logo, a phone number or short promo code, and high contrast for daylight legibility is enough. Follow the media kit for exact dimensions and safe zones so a simple design still passes QA on the first submission.",
      ),
      heading("What a small test actually proves", "h2"),
      paragraph(
        "A short flight will not tell you brand lift the way a national campaign study would, but it will show you whether foot traffic, calls, or promo code redemptions move during the flight window, and it comes with a GPS proof-of-play summary so you know the plays actually happened on your booked corridor and dates.",
      ),
      heading("Scaling up once it works", "h2"),
      paragraph(
        "If a single-corridor burst performs, the natural next step is a weekly corridor book or a recurring monthly slot around paydays and peak shopping periods, not necessarily more corridors at once. Small businesses that scale OOH successfully usually deepen frequency on a proven route before widening geography.",
      ),
      paragraph(
        "Thinking about a first test flight? Start with one corridor, one message, and a modest budget. ",
        { text: "Estimate the cost on our pricing page", href: "/pricing" },
        ", then ",
        { text: "submit a brief", href: "/start-campaign" },
        " and we will confirm what is achievable at your price point.",
      ),
    ),
  },
  {
    slug: "how-admobi-driver-partner-network-works",
    title: "Inside the Admobi driver and rider partner network",
    excerpt:
      "How taxi and delivery bike owners in Nairobi join the Admobi network, what installation involves, and how monthly M-Pesa payouts are calculated.",
    topic: "company",
    featured: false,
    publishedAt: "2026-06-25T07:00:00.000Z",
    authorName: "Admobi editorial",
    authorRole: "Partner operations",
    seoTitle: "How the Admobi driver partner network works | Admobi Blog",
    seoDescription:
      "How taxi and delivery bike owners join Admobi, what free LED screen installation involves, and how monthly M-Pesa payouts are calculated from active hours.",
    cover: {
      alt: "Illustrated cover: Inside the Admobi driver and rider partner network in Nairobi",
      badge: "COMPANY",
      headline: ["Inside the Admobi", "partner network"],
      subtitle: "Drivers, riders & payouts",
      filename: "driver-partner-network-cover.png",
    },
    body: richText(
      paragraph(
        "Every taxi-top and delivery bike flight advertisers book runs on hardware fitted to real vehicles owned by real drivers and riders. The advertiser side of Admobi only works because the partner side, the fleet, is onboarded, paid, and maintained properly. Here is what that process looks like end to end.",
      ),
      heading("Applying to the network", "h2"),
      paragraph(
        "Owners of taxis and delivery bikes apply with a short form covering city and vehicle type. Applications are reviewed by city, and the team confirms eligibility and schedules installation, typically responding within three business days.",
      ),
      heading("Free installation, Admobi-owned hardware", "h2"),
      paragraph(
        "A certified technician fits the LED screen or enclosure directly to the vehicle, usually in under two hours. Admobi installs and owns the screen: drivers and riders do not pay for installation, maintenance, or replacement if a unit develops a fault under normal use.",
      ),
      heading("Running without extra work", "h2"),
      paragraph(
        "Screens play automatically during normal driving hours. Partners do not manage content, scheduling, or playback, that is handled centrally so a driver's job stays driving, not operating an ad unit. Every ad is reviewed by Admobi before it goes live, and partners can flag anything they are uncomfortable displaying.",
      ),
      heading("How payouts are calculated", "h2"),
      paragraph(
        "Monthly earnings are based on active screen hours and verified GPS data, the same data that generates advertiser-facing proof-of-play. Exact rates are confirmed at onboarding based on city and vehicle type, and payouts are made to M-Pesa by the 5th of each month.",
      ),
      heading("Vehicle requirements and flexibility", "h2"),
      paragraph(
        "Vehicles must be roadworthy, insured, and actively operating in a covered city; eligibility is confirmed before installation. The arrangement is not a long-term lock-in, either side can end it with 14 days notice, and Admobi arranges hardware collection at no cost to the partner.",
      ),
      heading("Why this matters to advertisers", "h2"),
      paragraph(
        "A well-onboarded, fairly paid partner fleet is what makes corridor coverage and GPS proof-of-play reliable for advertisers. When drivers and riders are compensated for active hours rather than a flat installation fee, screens stay switched on and maintained, which is the operational backbone behind every campaign brief Admobi confirms.",
      ),
      paragraph(
        "Own a taxi or delivery bike in Nairobi, Mombasa, or Kisumu? Apply to the partner network to start earning on routes you already drive.",
      ),
    ),
  },
]

async function createCoverImage(
  filePath: string,
  cover: SeedPost["cover"],
) {
  const escapeXml = (s: string) =>
    s
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")

  const svg = `
<svg width="1920" height="1080" xmlns="http://www.w3.org/2000/svg">
  <rect width="1920" height="1080" fill="#0f0f0f"/>
  <rect x="80" y="80" width="1760" height="920" fill="none" stroke="#2a2a2a" stroke-width="2"/>
  <text x="120" y="200" fill="#a3a3a3" font-family="system-ui, sans-serif" font-size="28" letter-spacing="6">${escapeXml(cover.badge)}</text>
  <text x="120" y="420" fill="#fafafa" font-family="system-ui, sans-serif" font-size="64" font-weight="600">${escapeXml(cover.headline[0])}</text>
  <text x="120" y="510" fill="#fafafa" font-family="system-ui, sans-serif" font-size="64" font-weight="600">${escapeXml(cover.headline[1])}</text>
  <text x="120" y="640" fill="#d4d4d4" font-family="system-ui, sans-serif" font-size="32">${escapeXml(cover.subtitle)}</text>
</svg>`

  await sharp(Buffer.from(svg)).png().toFile(filePath)
}

async function ensureCoverMedia(payload: Payload, cover: SeedPost["cover"]) {
  const existing = await payload.find({
    collection: "media",
    limit: 1,
    where: { alt: { equals: cover.alt } },
  })

  if (existing.docs[0]) {
    return existing.docs[0].id
  }

  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), "admobi-blog-"))
  const filePath = path.join(tmpDir, cover.filename)
  await createCoverImage(filePath, cover)

  const media = await payload.create({
    collection: "media",
    data: { alt: cover.alt },
    filePath,
  })

  await fs.rm(tmpDir, { recursive: true, force: true })
  return media.id
}

async function findPostBySlug(payload: Payload, slug: string) {
  const result = await payload.find({
    collection: "blog-posts",
    limit: 1,
    where: { slug: { equals: slug } },
  })
  return result.docs[0] ?? null
}

async function upsertPost(payload: Payload, post: SeedPost) {
  const featuredImageId = await ensureCoverMedia(payload, post.cover)

  const postData = {
    title: post.title,
    slug: post.slug,
    excerpt: post.excerpt,
    featuredImage: featuredImageId,
    authorName: post.authorName,
    authorRole: post.authorRole,
    publishedAt: post.publishedAt,
    topic: post.topic,
    body: post.body as never,
    featured: post.featured,
    seoTitle: post.seoTitle,
    seoDescription: post.seoDescription,
    _status: "published" as const,
  }

  const existing = await findPostBySlug(payload, post.slug)
  if (existing) {
    await payload.update({
      collection: "blog-posts",
      id: existing.id,
      data: postData,
      draft: false,
    })
    console.log(`Blog post (updated & published): ${post.title}`)
  } else {
    await payload.create({
      collection: "blog-posts",
      draft: false,
      data: postData,
    })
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

  for (const post of SEED_POSTS) {
    await upsertPost(payload, post)
  }

  console.log(`\nSeeded ${SEED_POSTS.length} blog posts.`)
  process.exit(0)
}

seed().catch((error) => {
  console.error(error)
  process.exit(1)
})
