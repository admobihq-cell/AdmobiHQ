import type { TourChapter, TourStep } from "@workspace/mobile-ui"
import type { AdvertiserPermission } from "@workspace/ops-contracts"

type Step = TourStep & { needs?: AdvertiserPermission }
type Chapter = TourChapter & { needs?: AdvertiserPermission; steps: Step[] }

/**
 * The phone's counterpart of customer-web's lib/tour-chapters.ts. The screens differ, so the words
 * do too. `target` is a `TourTarget` id; `needs` is the permission the page or button asks for.
 * `firstRun` chapters play once by themselves, so keep them short; the rest wait in Account →
 * Product tour.
 */
export const TOUR_CHAPTERS: Chapter[] = [
  {
    key: "welcome",
    title: "Welcome",
    summary: "What Home shows you.",
    firstRun: true,
    steps: [
      {
        route: "/",
        title: "Welcome to Admobi",
        description:
          "Your ads, on screens riding on taxis and delivery bikes around the city. Here's a quick look around. It takes about a minute.",
      },
      {
        route: "/",
        target: "home-campaigns",
        title: "Home keeps you posted",
        description: "Once you have a campaign, look here for what's live, what's in review and anything waiting on you.",
      },
    ],
  },
  {
    key: "launch",
    title: "Launch a campaign",
    summary: "The brief, your artwork, dates and budget, then send it for review.",
    firstRun: true,
    needs: "campaigns:write",
    steps: [
      {
        route: "/",
        target: "home-new-campaign",
        title: "Start here",
        description: "Start a campaign from Home, or from the Campaigns tab.",
      },
      {
        route: "/campaigns/new",
        target: "wizard-steps",
        title: "Four short steps",
        description: "Brief, Artwork, Budget and Review. This bar shows where you are.",
      },
      {
        route: "/campaigns/new",
        target: "wizard-name",
        title: "Name it to save it",
        description: "Once it has a name, your campaign saves itself as a draft. Close the app and pick it up whenever you like.",
      },
      {
        route: "/campaigns/new",
        target: "wizard-format",
        title: "Choose where it plays",
        description: "Taxi tops, bikes or both. This decides the shape of the artwork you'll add next.",
      },
      {
        route: "/campaigns/new",
        target: "wizard-steps",
        title: "Then send it to us",
        description:
          "Add an image or video, pick your dates and set a budget. Our team reviews every campaign before it runs. If your wallet doesn't cover the budget, you can pay the difference as you submit.",
      },
    ],
  },
  {
    key: "funds",
    title: "Fund your wallet",
    summary: "Your balance, and topping up by M-Pesa or card.",
    firstRun: true,
    needs: "billing:read",
    steps: [
      {
        route: "/billing",
        target: "wallet-balance",
        title: "Your wallet",
        description: "The big figure is what you can spend now. Money set aside for campaigns you've submitted is counted separately.",
      },
      {
        route: "/billing",
        target: "wallet-top-up",
        needs: "billing:write",
        title: "Top up",
        description: "Add money by M-Pesa or card. With money already there, you can submit a campaign without stopping to pay.",
      },
    ],
  },
  {
    key: "more",
    title: "Find this again",
    summary: "Where the tour lives.",
    firstRun: true,
    steps: [
      {
        route: "/settings",
        target: "account-tour",
        title: "Replay any part",
        description: "Product tour has a short guide for everything else too, like inviting a teammate or asking for a refund.",
      },
    ],
  },
  {
    key: "track",
    title: "Track your campaigns",
    summary: "Find a campaign, see its status and act on changes.",
    steps: [
      {
        route: "/campaigns",
        target: "campaigns-list",
        title: "Every campaign",
        description: "Each one shows its status, dates and budget. Tap one for its artwork, delivery and report.",
      },
      {
        route: "/campaigns",
        target: ["campaigns-filters", "campaigns-list"],
        title: "Narrow it down",
        description: "When you have campaigns, filters along the top show only what's live, in review or still a draft.",
      },
      {
        route: "/campaigns",
        target: ["campaigns-filters", "campaigns-list"],
        title: "When something needs you",
        description:
          "If our team asks for changes, the campaign appears under Needs you with a note on what to fix. Open it, make the changes and send it back.",
      },
    ],
  },
  {
    key: "calendar",
    title: "Plan on the calendar",
    summary: "See your campaigns by date, move drafts and plan new ones.",
    steps: [
      {
        route: "/calendar",
        target: "calendar-grid",
        title: "Your campaigns by date",
        description: "Tap a day to see what runs on it, listed below the calendar.",
      },
      {
        route: "/calendar",
        target: "calendar-grid",
        needs: "campaigns:write",
        title: "Hold to plan",
        description:
          "Hold a day to plan a campaign from it. Hold a draft to move it, or drag its ends to change its length. Campaigns in review or approved can't be moved.",
      },
    ],
  },
  {
    key: "media",
    title: "Keep artwork in one place",
    summary: "Upload images and videos once and use them in any campaign.",
    needs: "media:read",
    steps: [
      {
        route: "/media",
        target: "media-find",
        title: "Your media library",
        description: "Everything your team has uploaded. Search by name, or filter by images, videos, starred or unused.",
      },
      {
        route: "/media",
        target: "media-add",
        needs: "media:write",
        title: "Add files or folders",
        description: "Upload artwork here and pick it in any campaign's Artwork step. Folders keep brands or seasons apart.",
      },
    ],
  },
  {
    key: "reports",
    title: "Measure results",
    summary: "Delivery, audience and spend, for the dates you choose.",
    needs: "reports:read",
    steps: [
      {
        route: "/reports",
        target: "reports-tabs",
        title: "Five views",
        description: "Overview, Delivery, Audience, Spend and Campaigns. The figures fill in once a campaign is live.",
      },
      {
        route: "/reports",
        target: "reports-filter",
        title: "Pick dates and filters",
        description: "Change the period here, or look at one campaign, area, format or time of day. Delivery and Campaigns can be exported as CSV.",
      },
    ],
  },
  {
    key: "map",
    title: "See where your ads run",
    summary: "The areas your campaigns cover.",
    steps: [
      {
        route: "/map",
        target: "map-layers",
        title: "Turn layers on and off",
        description: "Areas shows where your campaigns run. Routes and proof of play use example data for now.",
      },
    ],
  },
  {
    key: "refund",
    title: "Request a refund",
    summary: "Get money you haven't spent sent back to you.",
    needs: "billing:write",
    steps: [
      {
        route: "/billing",
        target: "wallet-balance",
        title: "Start from your balance",
        description: "You can ask for up to what's available now. Money held for campaigns isn't included.",
      },
      {
        route: "/billing",
        target: "wallet-more",
        title: "Request a refund",
        description: "The option is in this list whenever you have money available. Our team handles the request and sends the money back.",
      },
    ],
  },
  {
    key: "invoices",
    title: "Get invoices and statements",
    summary: "Receipts, invoices and monthly statements as PDFs.",
    needs: "billing:read",
    steps: [
      {
        route: "/wallet/invoices",
        title: "Invoices and receipts",
        description: "Every top-up gets a receipt here, next to quotes and invoices from your account manager. Open one to download the PDF.",
      },
      {
        route: "/wallet/statements",
        title: "Monthly statements",
        description: "One for each month: what came in, what was spent and your closing balance. Open a month to download it.",
      },
      {
        route: "/wallet/transactions",
        title: "Every transaction",
        description: "Search top-ups, spend and refunds, and export the list as CSV for your accounts.",
      },
    ],
  },
  {
    key: "invite",
    title: "Add a team member",
    summary: "Invite a colleague and choose what they can do.",
    needs: "team:manage",
    steps: [
      {
        route: "/settings/team",
        target: "team-invite",
        title: "Invite someone",
        description: "Enter their email and choose a role. They'll get a link to join your organization.",
      },
      {
        route: "/settings/team",
        target: "team-members",
        title: "Change or remove access",
        description: "Tap a member to change their role or remove them. Invitations nobody has accepted yet are listed below.",
      },
      {
        route: "/settings/team/roles",
        target: "roles-list",
        title: "What each role can do",
        description: "Open a role to see its permissions. Submitting campaigns and topping up both spend money, so choose who can.",
      },
    ],
  },
  {
    key: "notifications",
    title: "Get alerts on this phone",
    summary: "Hear about approvals, payments and replies.",
    steps: [
      {
        route: "/settings/notifications",
        target: "notifications-status",
        title: "Turn alerts on",
        description: "This shows whether alerts are on for this phone. If they're off, you can turn them on here.",
      },
    ],
  },
  {
    key: "support",
    title: "Get help from our team",
    summary: "Send a request and follow the conversation.",
    steps: [
      {
        route: "/settings/support",
        target: "support-new",
        title: "Ask us anything",
        description: "Send a request about a campaign, your artwork or a payment. Replies appear here and in your notifications.",
      },
    ],
  },
  {
    key: "account",
    title: "Update your profile",
    summary: "Your name, how you sign in and where you're signed in.",
    steps: [
      {
        route: "/settings/account",
        target: "account-profile",
        title: "Your profile",
        description: "Tap Edit to change your name. Below it is how you sign in, and every device you're signed in on.",
      },
    ],
  },
  {
    key: "activity",
    title: "See who did what",
    summary: "Changes made across your organization.",
    needs: "activity:read",
    steps: [
      {
        route: "/settings/activity",
        title: "Activity",
        description: "Campaign decisions, team changes and edits, newest first, with who made each one.",
      },
    ],
  },
]
