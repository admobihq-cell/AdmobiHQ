import type { TourChapter } from "@workspace/ui/components/tour-provider"

/**
 * Each chapter opens the pages it covers and points at what you do there.
 * Steps only point; they never click, so a replay can't create or change
 * anything. Selectors are `data-tour-id`s in AppShell and the page views, plus
 * the shared dashboard blocks (`toolbar`, `kpis`, `ledger`, `tabs`, `board`).
 * `firstRun` chapters auto-play once per account; the rest wait in
 * Settings → Product tour.
 */
const nav = (label: string) => `[data-tour-id="tour-nav-${label}"]`

export const customerTourChapters: TourChapter[] = [
  {
    key: "welcome",
    title: "Welcome",
    summary: "A quick lay of the land: the sidebar and your Overview.",
    firstRun: true,
    steps: [
      {
        title: "Welcome to Admobi",
        description:
          "Admobi puts your ads on screens riding on taxis around the city. This tour opens each page and shows you what to do there. It takes about three minutes.",
        selector: '[data-tour-id="tour-logo"]',
        placement: "bottomLeft",
        type: "primary",
      },
      {
        route: "/",
        title: "Your campaigns at a glance",
        description:
          "Overview answers three questions: what's running right now, what's with our review team, and what's waiting on you.",
        selector: "main h1",
      },
      {
        route: "/",
        title: "The numbers that matter",
        description:
          "Spend, delivery and live campaigns for the period you pick. Change the period here and every card follows.",
        selector: 'main [data-tour-id="toolbar"], main [data-tour-id="kpis"]',
      },
    ],
  },
  {
    key: "launch",
    title: "Launch a campaign",
    summary: "The main flow: brief, flight and budget, artwork, then submit for review.",
    firstRun: true,
    steps: [
      {
        route: "/",
        title: "Start here",
        description: "New campaign is always one click away, on Overview and on Campaigns.",
        selector: 'main a[href="/campaigns/new"]',
        placement: "bottomRight",
      },
      {
        route: "/campaigns/new",
        title: "Four steps to a live campaign",
        description:
          "Brief, Flight & budget, Creative, Review. The bar stays pinned while you scroll, so you always know where you are.",
        selector: '[data-tour-id="wizard-stepper"]',
      },
      {
        route: "/campaigns/new",
        title: "Name it to start a draft",
        description:
          "As soon as the campaign has a name it's saved as a draft. From then on a refresh, or coming back next week, picks up where you left off.",
        selector: "#campaign-name",
      },
      {
        route: "/campaigns/new",
        title: "Where it runs",
        description: "Pick every market the campaign should run in. You can choose more than one.",
        selector: '[data-tour-id="wizard-markets"]',
      },
      {
        route: "/campaigns/new",
        title: "Pick a format",
        description:
          "The format decides which screens carry your ad, and so which artwork you'll upload in the Creative step.",
        selector: '[data-tour-id="wizard-format"]',
      },
      {
        route: "/campaigns/new",
        title: "Save or carry on",
        description:
          "Continue moves to Flight & budget. Save draft takes you out and keeps everything for later.",
        selector: '[data-tour-id="wizard-actions"]',
        placement: "top",
      },
      {
        route: "/campaigns/new",
        title: "Flight & budget",
        description:
          "Next, choose start and end dates and a budget in KES. Not sure what to spend? The estimator prices it on our published rate card, and one click copies its figure into the budget.",
        selector: '[data-tour-id="wizard-stepper"]',
      },
      {
        route: "/campaigns/new",
        title: "Creative",
        description:
          "Upload artwork for every panel your format uses, or pick files you already have in Media Manager. A draft can be saved without artwork, but it can't be submitted.",
        selector: '[data-tour-id="wizard-stepper"]',
      },
      {
        route: "/campaigns/new",
        title: "Review & submit",
        description:
          "Check the summary and submit. If your balance doesn't cover the budget you'll pay the difference by M-Pesa or card. Our team then reviews the campaign; while it's in review you can't edit it.",
        selector: '[data-tour-id="wizard-stepper"]',
      },
    ],
  },
  {
    key: "funds",
    title: "Fund your account",
    summary: "Top up your balance and find every transaction, invoice and statement.",
    firstRun: true,
    steps: [
      {
        route: "/billing",
        title: "Your balance",
        description:
          "Finance & Billing tells you whether your campaigns are covered, and roughly when your funds run out at the current pace.",
        selector: "main h1",
      },
      {
        route: "/billing",
        title: "Top up",
        description:
          "Add funds by M-Pesa or card. Campaigns only run once your balance covers their budget, so topping up early stops them from stalling.",
        selector: '[data-tour-id="top-up"]',
      },
      {
        route: "/billing",
        title: "Transactions, invoices, statements",
        description:
          "Every top-up and charge is on Transactions. Download invoices and statements for your finance team from the other tabs.",
        selector: 'main [data-tour-id="tabs"], main [data-tour-id="toolbar"]',
      },
      {
        title: "Replay any chapter",
        description:
          "That's the main flow. Settings → Product tour has a searchable chapter for every other task, like inviting a teammate or requesting a refund, and you can replay any of them whenever you like.",
        selector: nav("settings"),
        placement: "right",
      },
    ],
  },
  {
    key: "track",
    title: "Track your campaigns",
    summary: "Board, table and card views, status filters, and opening a campaign.",
    steps: [
      {
        route: "/campaigns",
        title: "Every campaign, by status",
        description:
          "Campaigns are grouped by stage: Draft, In review, Needs changes, Scheduled, Live, Completed. Click a campaign to see its details, artwork and delivery.",
        selector: 'main [data-tour-id="board"], main table, main h1',
      },
      {
        route: "/campaigns",
        title: "Change the view",
        description:
          "Switch between board, cards and table. Your choice is remembered. Calendar opens the same campaigns on a month grid.",
        selector: '[data-tour-id="campaigns-actions"]',
        placement: "bottomRight",
      },
      {
        route: "/campaigns",
        title: "Drafts and changes requested",
        description:
          "Opening a draft takes you back into the campaign form at the first step that isn't finished; delete a draft from there too. If our team asks for changes, the campaign moves to Needs changes with a note saying what to fix.",
        selector: 'main [data-tour-id="board"], main table, main h1',
      },
    ],
  },
  {
    key: "calendar",
    title: "Plan on the calendar",
    summary: "See every flight on a month grid, move drafts, and drag to plan new ones.",
    steps: [
      {
        route: "/calendar",
        title: "Your flights over time",
        description:
          "Month, week and day views of every campaign. Overlaps are easy to spot before they cost you.",
        selector: '[data-tour-id="calendar-grid"]',
        placement: "top",
      },
      {
        route: "/calendar",
        title: "Drag to plan",
        description:
          "Drag across days to start a new campaign with those dates already filled in, or drag a draft to move it. Campaigns in review or approved are locked.",
        selector: '[data-tour-id="calendar-grid"]',
        placement: "top",
      },
      {
        route: "/calendar",
        title: "Unscheduled drafts",
        description: "Drafts without dates wait here. Drop one onto a start day to schedule it.",
        selector: '[data-tour-id="calendar-unscheduled"]',
        placement: "left",
      },
    ],
  },
  {
    key: "media",
    title: "Media Manager",
    summary: "Upload artwork once and reuse it on any campaign.",
    steps: [
      {
        route: "/media",
        title: "Your artwork library",
        description:
          "Everything you've uploaded for any campaign lives here, organised into folders.",
        selector: "main h1",
      },
      {
        route: "/media",
        title: "Upload and organise",
        description:
          "Upload artwork once and pick it in any campaign's Creative step. Folders keep brands or seasons apart.",
        selector: '[data-tour-id="media-actions"]',
        placement: "bottomRight",
      },
    ],
  },
  {
    key: "reports",
    title: "Measure results",
    summary: "Delivery, audience and spend reports, filters, and exports.",
    steps: [
      {
        route: "/reports",
        title: "How your campaigns are delivering",
        description:
          "Reports show plays, reach, where your ads ran and what they cost, once your campaigns are live.",
        selector: "main h1",
      },
      {
        route: "/reports",
        title: "Slice it your way",
        description:
          "Switch between Overview, Delivery, Audience, Spend and Campaigns, pick a period, filter by campaign or market, and export to CSV.",
        selector: 'main [data-tour-id="toolbar"]',
      },
      {
        route: "/reports",
        title: "How we estimate",
        description:
          "The measurement badge tells you how each figure was measured. Click it for the full method.",
        selector: 'main [data-tour-id="toolbar"]',
      },
    ],
  },
  {
    key: "map",
    title: "See your reach on the map",
    summary: "Where your campaigns run across the city's corridors.",
    steps: [
      {
        route: "/map",
        title: "Screens on the move",
        description:
          "Where your campaigns run across Nairobi's taxi-top corridors. For now the map shows illustrative data; live positions come later.",
        selector: "main",
        placement: "top",
      },
    ],
  },
  {
    key: "deliveries",
    title: "Book a delivery",
    summary: "A preview of sending parcels with screen-carrying drivers.",
    steps: [
      {
        route: "/deliveries",
        title: "Deliveries",
        description:
          "A preview of Admobi Deliveries: book a pickup and drop-off, and one of our drivers carries it alongside their screen. Booking isn't live yet.",
        selector: "main h1",
      },
    ],
  },
  {
    key: "refund",
    title: "Request a refund",
    summary: "Get money you haven't spent sent back to your M-Pesa or card.",
    steps: [
      {
        route: "/billing",
        title: "Start from your balance",
        description:
          "Refunds come out of your available balance: money you've paid in that isn't spent or held for a scheduled campaign.",
        selector: "main h1",
      },
      {
        route: "/billing",
        title: "Request refund",
        description:
          "This button sits beside Top up whenever you have money available. Enter an amount up to what's available and add a note if you like. If you don't see the button, there's nothing available to refund, or your role can't move money.",
        selector: '[data-tour-id="request-refund"], [data-tour-id="top-up"], main h1',
      },
      {
        route: "/billing?tab=transactions",
        title: "Follow it through",
        description:
          "Your request opens a billing case with our team, who send the money back to the M-Pesa number or card you paid with. Once it's sent it shows here as \"Refund to payer\".",
        selector: 'main [data-tour-id="ledger"], main [data-tour-id="tabs"]',
      },
    ],
  },
  {
    key: "invoices",
    title: "Download invoices and statements",
    summary: "Receipts, invoices, quotes and monthly statements as PDFs for your finance team.",
    steps: [
      {
        route: "/billing?tab=invoices",
        title: "Invoices and quotes",
        description:
          "Every top-up receipt and every invoice or quote our team sends you, newest first, each with its status: Unpaid, Overdue, Part-paid or Paid. Click one to download it as a PDF.",
        selector: 'main [data-tour-id="ledger"], main [data-tour-id="tabs"]',
      },
      {
        route: "/billing?tab=statements",
        title: "Monthly statements",
        description:
          "A statement for each month: what came in, what was spent, and your closing balance. Download any month as a PDF.",
        selector: 'main [data-tour-id="ledger"], main [data-tour-id="tabs"]',
      },
      {
        route: "/billing?tab=transactions",
        title: "Every transaction",
        description:
          "Every top-up, campaign charge, refund and adjustment, filtered by period. Export it as CSV for your accounts.",
        selector: 'main [data-tour-id="ledger"], main [data-tour-id="tabs"]',
      },
    ],
  },
  {
    key: "invite",
    title: "Add a team member",
    summary: "Invite a colleague and choose what they can do.",
    steps: [
      {
        route: "/settings/team",
        title: "Your team",
        description: "Everyone in your organization and any invites waiting to be accepted.",
        selector: "main h2, main h1",
      },
      {
        route: "/settings/team",
        title: "Invite",
        description:
          "Enter their email and pick a role. They get an email with a link to join your organization. Only admins can invite, so if you don't see the button, ask one.",
        selector: '[data-tour-id="team-invite"], main h1',
        placement: "bottomRight",
      },
      {
        route: "/settings/team",
        title: "Change or remove access",
        description:
          "Change a teammate's role, resend or revoke an invite, hand over ownership, or remove someone who has left, all from this list.",
        selector: "main table, main h1",
      },
    ],
  },
  {
    key: "roles",
    title: "Decide what each role can do",
    summary: "Who can draft or submit campaigns, see billing, or move money.",
    steps: [
      {
        route: "/settings/team/roles",
        title: "Roles and permissions",
        description:
          "Each role is a set of permissions: reading or managing campaigns, billing and reports. Submitting a campaign and topping up spend money, so give those only to people who should.",
        selector: "main h2, main h1",
      },
    ],
  },
  {
    key: "notifications",
    title: "Choose your notifications",
    summary: "Pick which updates reach you.",
    steps: [
      {
        route: "/settings/notifications",
        title: "Notification settings",
        description:
          "Turn each kind of update on or off: campaign alerts, wallet & billing alerts, the weekly performance digest and product updates. Notifications also land under the bell at the top of the page.",
        selector: "main h2, main h1",
      },
    ],
  },
  {
    key: "support",
    title: "Get help from our team",
    summary: "Open a support request and follow the conversation.",
    steps: [
      {
        route: "/settings/support",
        title: "Your support requests",
        description: "Every request you've opened, with its status and our replies.",
        selector: "main h2, main h1",
      },
      {
        route: "/settings/support/new",
        title: "Open a request",
        description:
          "Say what's wrong and, if it's about one campaign or a payment, which one. We reply on the request and you'll be notified.",
        selector: "main form, main h1",
      },
    ],
  },
  {
    key: "account",
    title: "Update your profile and company",
    summary: "Your name, sign-in details and your company's name.",
    steps: [
      {
        route: "/settings/account",
        title: "Profile & sign-in",
        description:
          "Your name, email, password and connected sign-in methods. Your company's name is changed from Team.",
        selector: "main h2, main h1",
      },
    ],
  },
  {
    key: "activity",
    title: "See who did what",
    summary: "An audit trail of changes made across your organization.",
    steps: [
      {
        route: "/settings/activity",
        title: "Activity",
        description:
          "Campaign decisions, team changes and edits across your organization: who did what, and when.",
        selector: "main h2, main h1",
      },
    ],
  },
]
