import type { TourChapter, TourStep } from "@workspace/mobile-ui"

/** `approved`: the page shows how to get verified until then. `deliveries`: the platform flag. */
type Need = "approved" | "deliveries"
type Step = TourStep & { needs?: Need }
type Chapter = TourChapter & { needs?: Need; steps: Step[] }

/**
 * The phone's counterpart of driver-web's lib/tour-chapters.ts. The screens differ, so the words do
 * too. `target` is a `TourTarget` id. `firstRun` chapters play once by themselves after approval, so
 * keep them short; the rest wait in Account → Product tour.
 */
export const TOUR_CHAPTERS: Chapter[] = [
  {
    key: "welcome",
    title: "Welcome",
    summary: "What Home shows you.",
    firstRun: true,
    needs: "approved",
    steps: [
      {
        route: "/",
        title: "Welcome to Admobi Driver",
        description: "Here's where to find your money, and how to get help fast. It takes about a minute.",
      },
      {
        route: "/",
        target: "home-payout",
        title: "Your money comes first",
        description: "Home opens on your latest payout and where it has got to. If one doesn't go through, it says so here and tells you what to check.",
      },
      {
        route: "/",
        target: "home-updates",
        title: "Updates from Admobi",
        description: "Payouts, replies from our team and news arrive under this bell.",
      },
    ],
  },
  {
    key: "paid",
    title: "How you get paid",
    summary: "Your payouts, and where the money goes.",
    firstRun: true,
    needs: "approved",
    steps: [
      {
        route: "/earnings",
        target: "earnings-total",
        title: "What you've earned",
        description: "Admobi pays once a month. This is what has reached you this year, and anything still on its way.",
      },
      {
        route: "/earnings",
        target: "earnings-history",
        title: "Every payout",
        description: "Each monthly payout is listed here once Admobi saves it. Tap one to see its progress or ask us about it.",
      },
      {
        route: "/settings",
        target: "account-payout",
        title: "Check where it goes",
        description: "This is the M-Pesa number or bank account we pay. If it's wrong, tap it to change it before the next payout.",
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
        target: "sos-button",
        title: "The SOS button",
        description:
          "Tap it after an accident, a breakdown or any danger. It opens a form, so nothing is sent by accident. It's on most screens, and always in Account.",
      },
      {
        route: "/sos",
        target: "sos-999",
        title: "In danger? Call 999 first",
        description: "Admobi is not an emergency service. If someone is hurt or in danger, call 999, then tell us.",
      },
      {
        route: "/sos",
        target: "sos-type",
        title: "Say what happened",
        description: "One tap is enough. Add a note or photos only if you can.",
      },
      {
        route: "/sos",
        target: "sos-send",
        title: "Then send it",
        description: "Our team is alerted straight away, with your location if you allow it. Only send it when it's real.",
      },
    ],
  },
  {
    key: "more",
    title: "Find your way back",
    summary: "Where these guides live.",
    firstRun: true,
    steps: [
      {
        route: "/settings",
        target: "account-tour",
        title: "See any of this again",
        description: "Product tour has a short guide for everything else, like reports and changing your payout details.",
      },
    ],
  },
  {
    key: "payout-details",
    title: "Change where you're paid",
    summary: "Your M-Pesa number or bank account.",
    steps: [
      {
        route: "/settings/payout",
        target: "payout-destination",
        title: "Where your money goes",
        description: "An M-Pesa number should be registered in your own name, or the payout may not go through.",
      },
      {
        route: "/settings/payout",
        target: "payout-change",
        needs: "approved",
        title: "Change it yourself",
        description: "We'll check it's really you first, so nobody else holding your phone can redirect your pay.",
      },
    ],
  },
  {
    key: "reports",
    title: "Get a weekly or monthly report",
    summary: "Your hours, distance and pay, to keep or share.",
    needs: "approved",
    steps: [
      {
        route: "/reports",
        target: "reports-period",
        title: "Pick a period",
        description: "This week, last week or a whole month. Pay is real; hours, distance and ads are samples until your screen reports them.",
      },
      {
        route: "/reports",
        target: "reports-share",
        title: "Save it or share it",
        description: "Send it as a PDF, or as a spreadsheet with a row for each day.",
      },
    ],
  },
  {
    key: "routes",
    title: "See where you drove",
    summary: "The map, and your best areas.",
    needs: "approved",
    steps: [
      {
        route: "/routes",
        target: "routes-map",
        title: "Your routes",
        description:
          "The map shows where you drove, and the list below ranks areas by how long your screen was on. These are samples until your screen reports where it has been.",
      },
    ],
  },
  {
    key: "deliveries",
    title: "Carry deliveries",
    summary: "A preview of delivery jobs.",
    needs: "deliveries",
    steps: [
      {
        route: "/deliveries",
        target: "deliveries-job-1",
        needs: "approved",
        title: "How a job will look",
        description: "Where to pick up, where to drop off and what you'd earn on top of your ads. These are examples, so none can be accepted yet.",
      },
      {
        route: "/settings/preferences",
        target: "preferences-deliveries",
        needs: "approved",
        title: "Turn it on when it's ready",
        description: "This switch will work once delivery jobs start.",
      },
    ],
  },
  {
    key: "support",
    title: "Ask a question or report a problem",
    summary: "Payouts, your screen or your account.",
    steps: [
      {
        route: "/settings/support",
        target: "support-new",
        title: "Ask the Admobi team",
        description: "Start a new request for anything that isn't an emergency. Our replies show up on this page and under the bell on Home.",
      },
    ],
  },
  {
    key: "profile",
    title: "Update your name and sign-in",
    summary: "Your details, and the phones you're signed in on.",
    steps: [
      {
        route: "/settings/profile",
        target: "profile-name",
        title: "Your name",
        description: "Edit changes the name we greet you with. The details we checked against your ID are below it.",
      },
      {
        route: "/settings/security",
        target: "security-methods",
        title: "How you sign in",
        description: "Your email and Google account. Further down are the devices you're signed in on, so you can sign out one you've lost.",
      },
    ],
  },
]
