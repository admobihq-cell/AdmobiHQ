import type { TourChapter } from "@workspace/ui/components/tour-provider"

/**
 * Each chapter opens the pages it covers and points at what you do there.
 * Steps only point; they never click, so a replay can't approve, send or
 * record anything. Steps on pages this role can't open are dropped by the
 * shell's `canOpen` (built from `canSeeNavItem`), so chapters and the first run
 * follow permissions with no per-chapter config. `firstRun` chapters auto-play once per account; the rest wait in
 * Settings → Product tour.
 */
const nav = (slug: string) => `[data-tour-id="tour-nav-${slug}"]`
const toolbar = 'main [data-tour-id="table-toolbar"]'
const table = "main table, main h1"

export const opsTourChapters: TourChapter[] = [
  {
    key: "welcome",
    title: "Welcome to the Ops Console",
    summary: "The sidebar, your Overview, search and notifications.",
    firstRun: true,
    steps: [
      {
        title: "Welcome to the Ops Console",
        description:
          "Command central for Admobi's fleet, drivers, advertisers and money. This tour opens the queues your role works and shows you how to clear them.",
        selector: '[data-tour-id="tour-logo"]',
        placement: "bottomLeft",
        type: "primary",
      },
      {
        route: "/overview",
        title: "Start every day here",
        description:
          "Overview greets you with the period's headline figure and the top items waiting on someone. Pick 7, 30 or 90 days in the banner.",
        selector: "main h1",
      },
      {
        route: "/overview",
        title: "What came in",
        description:
          "A card per public form and queue: how many arrived in the period, the change against the period before, and a link to the list.",
        selector: 'main [data-tour-id="kpis"], main h1',
      },
      {
        title: "Badges mean work",
        description:
          "A number beside a sidebar item counts what's waiting for review there. Press ⌘K (Ctrl K) anywhere to search records and jump to any page.",
        selector: nav("driver-applications") + ", " + nav("campaigns") + ", " + nav("overview"),
        placement: "right",
      },
    ],
  },
  {
    key: "driver-review",
    title: "Review driver applications",
    summary: "Verify new drivers: open an application, check documents, decide.",
    firstRun: true,
    steps: [
      {
        route: "/driver-applications",
        title: "The application queue",
        description:
          "Every driver who has applied, with their status. The sidebar badge counts the ones still waiting for review.",
        selector: "main h1",
      },
      {
        route: "/driver-applications",
        title: "Find who you need",
        description: "Search by name, phone or city, filter by status, and export what you see.",
        selector: toolbar,
      },
      {
        route: "/driver-applications",
        title: "Open one to review it",
        description:
          "Click an application to see the driver's details, ID, licence and vehicle documents. Approve, request changes, or reject; the driver sees your reason for the last two.",
        selector: table,
        placement: "top",
      },
      {
        route: "/driver-applications",
        title: "Many at once",
        description:
          "Tick rows to approve or reject in bulk. Only applications still in review change; anything already decided is skipped. Requesting changes is done one at a time.",
        selector: table,
        placement: "top",
      },
    ],
  },
  {
    key: "campaign-review",
    title: "Review advertiser campaigns",
    summary: "Approve, request changes or reject what advertisers submit.",
    firstRun: true,
    steps: [
      {
        route: "/campaigns",
        title: "Campaigns by stage",
        description:
          "Columns run In review → Needs changes → Scheduled → Live → Completed. Start with In review: that's the queue the badge counts.",
        selector: 'main [data-tour-id="board"], main table, main h1',
        placement: "top",
      },
      {
        route: "/campaigns",
        title: "Board or table",
        description:
          "Switch to the table to search, filter, export or tick several campaigns to approve or reject together.",
        selector: 'main [data-tour-id="kpis"], ' + toolbar + ", main h1",
      },
      {
        route: "/campaigns",
        title: "Open one to decide",
        description:
          "A campaign shows its brief, dates, budget and every creative with a size check. Approve it, request changes, or reject; the advertiser sees your reason when you don't approve. An approval can be walked back later, with a reason.",
        selector: 'main [data-tour-id="board"], main table, main h1',
        placement: "top",
      },
    ],
  },
  {
    key: "sos",
    title: "Respond to a driver SOS",
    summary: "Acknowledge fast, call the driver, then resolve with a note.",
    firstRun: true,
    steps: [
      {
        route: "/sos",
        title: "The emergency queue",
        description:
          "Unacknowledged incidents always sit on top, with a clock that turns red after five minutes. Check this before anything else.",
        selector: "main h1",
      },
      {
        route: "/sos",
        title: "Acknowledge, then call",
        description:
          "Open an incident and Acknowledge it: the driver is told someone is on it. Then call or WhatsApp them from the driver card; their location and photos are there too.",
        selector: table,
        placement: "top",
      },
      {
        route: "/sos",
        title: "Close it properly",
        description:
          "Mark it in progress while you work it, and Resolve with a note, which the driver sees. Internal notes on the thread stay private to ops.",
        selector: table,
        placement: "top",
      },
      {
        title: "Replay any chapter",
        description:
          "Those are the core queues. Settings → Product tour has a searchable chapter for every other task, like writing an invoice or messaging advertisers.",
        selector: nav("settings") + ", " + nav("team") + ", " + nav("overview"),
        placement: "right",
      },
    ],
  },
  {
    key: "support",
    title: "Work the support queue",
    summary: "Driver and advertiser cases, replies and refund requests.",
    steps: [
      {
        route: "/support",
        title: "Support cases",
        description:
          "Driver and advertiser requests that need a reply, including refund requests advertisers send from Billing.",
        selector: "main h1",
      },
      {
        route: "/support",
        title: "Find and filter",
        description: "Search and filter by status or type, and export what you see.",
        selector: toolbar,
      },
      {
        route: "/support",
        title: "Open a case to reply",
        description: "Open a case to read the thread, reply, and move it along to resolved.",
        selector: table,
        placement: "top",
      },
    ],
  },
  {
    key: "invoice",
    title: "Write a quote or invoice",
    summary: "Bill work paid outside the wallet: bank, paybill, cheque or cash.",
    steps: [
      {
        route: "/finances?tab=documents",
        title: "Invoices & quotes",
        description:
          "Every quote and invoice ops has written, with outstanding and overdue totals. These are for money that doesn't go through the Paystack wallet.",
        selector: 'main [data-tour-id="ledger"], main h1',
      },
      {
        route: "/finances?tab=documents",
        title: "New",
        description: "Start a quote or an invoice. Numbers are assigned on first save and never repeat.",
        selector: 'main a[href="/finances/documents/new"], main h1',
      },
      {
        route: "/finances/documents/new",
        title: "Fill it in, watch the PDF",
        description:
          "Pick the advertiser organization (or tick Not a customer yet for a prospect), add lines, discount and tax. The preview on the right is the real PDF they'll get.",
        selector: "main form, main h1",
      },
      {
        route: "/finances/documents/new",
        title: "Send, then record payment",
        description:
          "Mark as sent locks it, shows it in the advertiser's Billing and emails the PDF. When money arrives, Record payment on the invoice. To change a sent document, void it and issue a new one.",
        selector: "main form, main h1",
      },
    ],
  },
  {
    key: "add-funds",
    title: "Add funds to an advertiser's wallet",
    summary: "Record a top-up, spend, refund or adjustment by hand.",
    steps: [
      {
        route: "/finances?tab=ledger",
        title: "The ledger",
        description:
          "Every wallet movement across all advertisers: money in green, money out red. When a bank payment arrives, this is where you credit it.",
        selector: 'main [data-tour-id="ledger"], main h1',
      },
      {
        route: "/finances?tab=ledger",
        title: "Record transaction",
        description:
          "Choose the organization, type (top-up, spend, refund or adjustment), amount and a reason. Entries can't be edited or deleted: fix a mistake with an adjustment.",
        selector: 'main [data-tour-id="ledger"], main h1',
      },
    ],
  },
  {
    key: "finances",
    title: "Check the money",
    summary: "Revenue, what needs attention, wallets, payouts and Paystack.",
    steps: [
      {
        route: "/finances",
        title: "Finances",
        description: "Revenue, wallet funds held and tool costs for the period.",
        selector: "main h1",
      },
      {
        route: "/finances",
        title: "The tabs",
        description:
          "Needs attention lists what to fix first. Wallets shows each advertiser's balance, Payouts what drivers are owed, and Paystack the payments, settlements, transfers and refunds straight from Paystack.",
        selector: 'main [data-tour-id="tabs"], main [data-tour-id="toolbar"], main h1',
      },
      {
        route: "/finances?tab=paystack",
        title: "Payment not credited?",
        description:
          "Each Paystack payment shows whether it reached Admobi. One marked Not credited has a Sync button that credits it to the wallet.",
        selector: 'main [data-tour-id="ledger"], main h1',
      },
    ],
  },
  {
    key: "announce",
    title: "Message drivers or advertisers",
    summary: "Send an announcement to an app, or a message to chosen organizations.",
    steps: [
      {
        route: "/announcements",
        title: "Announcements",
        description: "Everything sent, with how many devices it reached. Open one to see it, delete it or resend it.",
        selector: "main h1",
      },
      {
        route: "/announcements",
        title: "Compose",
        description:
          "Write for the customer app, the driver app or both, with a live phone preview. The Organizations tab messages chosen advertiser organizations by in-app notice, push and email. Templates hold reusable wording.",
        selector: toolbar + ", main h1",
      },
    ],
  },
  {
    key: "advertisers",
    title: "Look up an advertiser",
    summary: "Organizations, their members, campaigns and wallet.",
    steps: [
      {
        route: "/advertiser-orgs",
        title: "Advertiser orgs",
        description:
          "Every advertiser organization with its owner, members, campaigns and wallet balance. Amber flags mark a missing billing email or KRA PIN.",
        selector: "main h1",
      },
      {
        route: "/advertiser-orgs",
        title: "Open one",
        description: "Members and roles, pending invitations, their campaigns and their activity.",
        selector: table,
        placement: "top",
      },
    ],
  },
  {
    key: "fleet",
    title: "Manage drivers and fleet partners",
    summary: "Driver records, fleet partners, and the live map.",
    steps: [
      {
        route: "/drivers",
        title: "Drivers",
        description: "Every driver record. Click one to see or edit it.",
        selector: toolbar + ", main h1",
      },
      {
        route: "/fleet",
        title: "Fleet partners",
        description: "The companies whose vehicles carry Admobi screens. Add or edit them here.",
        selector: toolbar + ", main h1",
      },
      {
        route: "/map",
        title: "The map",
        description:
          "Vehicles, what's on each screen, and screens needing attention. It runs on simulated data until real telemetry is wired.",
        selector: "main",
        placement: "top",
      },
    ],
  },
  {
    key: "leads",
    title: "Follow up leads and sign-ups",
    summary: "Campaign leads, the waitlist and media-kit requests from the website.",
    steps: [
      {
        route: "/leads",
        title: "Campaign leads",
        description:
          "Advertisers who filled in the Start a campaign form on the website. Not the same as Campaigns, which advertisers submit from the app.",
        selector: toolbar + ", main h1",
      },
      {
        route: "/waitlist",
        title: "Waitlist",
        description: "People who joined the waitlist on the website.",
        selector: toolbar + ", main h1",
      },
      {
        route: "/media-kit",
        title: "Media kit requests",
        description: "Who asked for the media kit, so sales can follow up.",
        selector: toolbar + ", main h1",
      },
    ],
  },
  {
    key: "team",
    title: "Add an ops teammate",
    summary: "Invite staff and decide what each role can see and do.",
    steps: [
      {
        route: "/team",
        title: "Team",
        description: "Everyone with access to the console. Invite new staff from here and give them a role.",
        selector: toolbar + ", main h1",
      },
      {
        route: "/team/roles",
        title: "Roles",
        description:
          "A grid of permissions by role. A permission decides which sidebar areas and actions a role gets, so a new hire sees only what they need.",
        selector: "main table, main h1",
      },
    ],
  },
  {
    key: "audit",
    title: "See who did what",
    summary: "The audit trail of every change in the console and from public forms.",
    steps: [
      {
        route: "/activity",
        title: "Activity",
        description: "Every create, edit, decision, broadcast and form submission, with who did it and when.",
        selector: toolbar + ", main h1",
      },
    ],
  },
  {
    key: "settings",
    title: "Platform settings",
    summary: "Choose your alerts, pause part of Admobi in a hurry, and turn product areas on or off.",
    steps: [
      {
        route: "/settings/alerts",
        title: "My alerts",
        description: "Choose which alerts reach your phone and your email, and send yourself a test. SOS always rings phones.",
        selector: "main h2, main h1",
      },
      {
        route: "/settings/company",
        title: "Company & billing",
        description:
          "Admins keep Admobi's KRA PIN, bank and paybill details here. New invoices and quotes use them; ones already sent never change.",
        selector: "main h2, main h1",
      },
      {
        route: "/settings/pauses",
        title: "Pause switches",
        description:
          "Stop payments, payouts, bookings or driver sign-ups for everyone, straight away. Every console page shows what is paused until someone resumes it.",
        selector: "main h2, main h1",
      },
      {
        route: "/settings/health",
        title: "Health",
        description:
          "Admins see whether the jobs Admobi runs by itself are on time, and what the last run did. Failed and late jobs come first.",
        selector: "main h2, main h1",
      },
      {
        route: "/settings/flags",
        title: "Flags",
        description:
          "Switch product areas on or off for drivers and advertisers, like Deliveries. Changes apply to everyone, so check before you flip one.",
        selector: "main h2, main h1",
      },
    ],
  },
]
