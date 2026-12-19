import type { TourChapter } from "@workspace/ui/components/tour-provider"

/**
 * Each chapter opens the pages it covers and points at what you do there.
 * Steps only point; they never click, so a replay can't send an SOS or change
 * anything. Selectors are `data-tour-id`s in AppShell and the page views, plus
 * the shared dashboard blocks (`toolbar`, `kpis`, `ledger`). `firstRun`
 * chapters auto-play once per account, after the driver is approved; the rest
 * wait in Settings → Product tour.
 */
const nav = (label: string) => `[data-tour-id="tour-nav-${label}"]`

export const driverTourChapters: TourChapter[] = [
  {
    key: "welcome",
    title: "Welcome aboard",
    summary: "Your dashboard: screen time, where you drove, and your latest payout.",
    firstRun: true,
    steps: [
      {
        title: "You're approved. Welcome aboard",
        description:
          "Your account just got the green light. This tour opens each page and shows you what's there, so you're ready before your first shift.",
        selector: '[data-tour-id="tour-logo"]',
        placement: "bottomLeft",
        type: "primary",
      },
      {
        route: "/",
        title: "Your shift at a glance",
        description:
          "Screen time, distance, your busiest areas and times, your latest payout and news from Admobi, all on one page.",
        selector: "main h1",
      },
      {
        route: "/",
        title: "Pick a period",
        description: "Change the period here and every number and chart on the page follows.",
        selector: 'main [data-tour-id="toolbar"]',
      },
      {
        route: "/",
        title: "Your latest payout",
        description:
          "What Admobi has saved for you for the latest month, and where it's going. If a payout fails, a red notice appears at the top of this page saying what to fix.",
        selector: '[data-tour-id="latest-payout"]',
      },
    ],
  },
  {
    key: "paid",
    title: "How you get paid",
    summary: "Monthly payouts, their status, and downloading your history.",
    firstRun: true,
    steps: [
      {
        route: "/earnings",
        title: "Earnings",
        description:
          "Every monthly payout Admobi has saved for you: totals for the year, payouts by month, and where each one went.",
        selector: "main h1",
      },
      {
        route: "/earnings",
        title: "Latest payout",
        description: "The newest month, its amount and status, and the M-Pesa number or bank account it goes to.",
        selector: '[data-tour-id="latest-payout"]',
      },
      {
        route: "/earnings",
        title: "Payout history",
        description:
          "Every payout, newest first. Filter by status, and download it all as CSV. An amount that's struck through didn't reach you.",
        selector: 'main [data-tour-id="ledger"], main h1',
        placement: "top",
      },
    ],
  },
  {
    key: "safety",
    title: "Get help in an emergency",
    summary: "The SOS button: what it does, and what to do first.",
    firstRun: true,
    steps: [
      {
        route: "/",
        title: "The SOS button",
        description:
          "This red button is on every page. Tap it if you've had an accident, been harassed, robbed, or your screen or vehicle is damaged.",
        selector: '[data-tour-id="sos-fab"]',
        placement: "topRight",
      },
      {
        route: "/sos",
        title: "Life-threatening? Call 999 first",
        description:
          "Admobi is not an emergency service. If someone is hurt or in danger, call 999 first, then tell us here.",
        selector: '[data-tour-id="sos-999"]',
        placement: "left",
      },
      {
        route: "/sos",
        title: "Tell us what happened",
        description:
          "Pick what happened, add details or photos if you can. Sending alerts the ops team straight away, with your location if you allow it, and they'll call you.",
        selector: '[data-tour-id="sos-type"]',
      },
      {
        route: "/sos",
        title: "Send it",
        description: "Only send when it's real: ops treats every report as urgent.",
        selector: '[data-tour-id="sos-send"]',
        placement: "top",
      },
      {
        title: "Replay any chapter",
        description:
          "That's the essentials. Settings → Product tour has a searchable chapter for everything else, like reports or changing your payout details. Replay any of them whenever you like.",
        selector: nav("settings"),
        placement: "right",
      },
    ],
  },
  {
    key: "reports",
    title: "Get a weekly or monthly report",
    summary: "Your hours, distance and pay, printed, saved as PDF or downloaded.",
    steps: [
      {
        route: "/reports",
        title: "Reports",
        description:
          "Adds up your hours logged in, driving and with the screen on, plus distance and pay, for a week or a month.",
        selector: "main h1",
      },
      {
        route: "/reports",
        title: "Print, save or download",
        description:
          "Print the report or save it as a PDF, or download the days as a CSV spreadsheet.",
        selector: '[data-tour-id="report-actions"]',
        placement: "bottomRight",
      },
    ],
  },
  {
    key: "routes",
    title: "See where you drove",
    summary: "Your driving history and which areas earned the most.",
    steps: [
      {
        route: "/routes",
        title: "Your routes",
        description:
          "Where you've driven, and your areas ranked by screen-on time and ad plays, so you can plan smarter shifts.",
        selector: "main",
        placement: "top",
      },
    ],
  },
  {
    key: "deliveries",
    title: "Carry deliveries",
    summary: "A preview of delivery jobs, and opting in to carry them.",
    steps: [
      {
        route: "/deliveries",
        title: "Deliveries (preview)",
        description:
          "How delivery jobs will look once Admobi Deliveries ships: pick up near you, carry it alongside your screen, and get paid on top of your ad earnings. Jobs can't be accepted yet.",
        selector: "main h1",
      },
      {
        route: "/settings/preferences",
        title: "Opt in",
        description:
          "Turn this on to receive nearby delivery jobs once dispatch is live. You can turn it off any time.",
        selector: "main h2, main h1",
      },
    ],
  },
  {
    key: "payout-details",
    title: "Check or change your payout details",
    summary: "The M-Pesa number or bank account your payouts go to.",
    steps: [
      {
        route: "/settings/account",
        title: "Account status",
        description:
          "Your verification status and everything you submitted when you applied, including your payout details: M-Pesa number or bank account.",
        selector: "main h2, main h1",
      },
      {
        route: "/settings/support",
        title: "Need to change them?",
        description:
          "Once you're approved, payout details can't be edited from the app. Ask us here and we'll update them for you.",
        selector: "main h2, main h1",
      },
    ],
  },
  {
    key: "support",
    title: "Ask a question or report a problem",
    summary: "Non-emergency help: payouts, your screen, your account.",
    steps: [
      {
        route: "/settings/support",
        title: "Help & contact",
        description:
          "For anything that isn't an emergency, like a payout question or a screen that won't turn on, open a request here and follow our replies.",
        selector: "main h2, main h1",
      },
    ],
  },
  {
    key: "profile",
    title: "Update your profile and sign-in",
    summary: "Your name, sign-in details and notifications.",
    steps: [
      {
        route: "/settings/profile",
        title: "Profile & sign-in",
        description: "Your name and how you sign in, including a connected Google account.",
        selector: "main h2, main h1",
      },
      {
        title: "Notifications",
        description:
          "Application updates and announcements from Admobi land under the bell and on the Notifications page.",
        selector: nav("notifications"),
        placement: "right",
      },
    ],
  },
]
