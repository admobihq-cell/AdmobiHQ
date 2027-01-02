import type { TourChapter } from "@workspace/mobile-ui"

/**
 * The phone's counterpart of apps/ops' lib/tour-chapters.ts. The screens differ, so the words do too.
 * `target` is a `TourTarget` id. A step is left out for someone who can't open its page; `needs` is
 * only for a step that's about less than the whole page, and names the screen whose rule applies.
 * `firstRun` chapters play once by themselves, so keep them short; the rest wait in Account →
 * Product tour. Never open Money's Ledger: that marks payments as seen for the whole team.
 */
const CHAPTERS: TourChapter[] = [
  {
    key: "welcome",
    title: "Welcome",
    summary: "Overview, search and what's waiting for you.",
    firstRun: true,
    steps: [
      {
        route: "/dashboard",
        title: "Welcome to Admobi Ops",
        description: "This is the ops console for your pocket. Here's a quick look at the parts your role covers.",
      },
      {
        route: "/dashboard",
        target: "dashboard-banner",
        title: "Start here each day",
        description: "Overview counts what needs you and lists the most urgent first. The figures for your sections are below.",
      },
      {
        route: "/dashboard",
        target: "dashboard-actions",
        title: "Search, alerts and you",
        description: "Search finds any record you can open. The bell lists everything waiting on you, one by one. Your initials open your account.",
      },
    ],
  },
  {
    key: "campaign-review",
    title: "Review advertiser campaigns",
    summary: "Approve, ask for changes or reject what advertisers send.",
    firstRun: true,
    steps: [
      {
        route: "/campaigns",
        target: "campaigns-stages",
        title: "Campaigns by stage",
        description: "It opens on the ones in review, longest wait first. Tap Stage to see the others.",
      },
      {
        route: "/campaigns",
        title: "Open one to decide",
        description:
          "You'll see the artwork, brief, dates and budget. Approve it, ask for changes or reject it. The advertiser reads your reason word for word. Hold a campaign in the list to select several at once.",
      },
    ],
  },
  {
    key: "driver-review",
    title: "Review driver applications",
    summary: "Check a new driver's details and documents, then decide.",
    firstRun: true,
    steps: [
      {
        route: "/driver-applications",
        target: "applications-status",
        title: "Drivers waiting to start",
        description: "This opens on the ones to review. You can always find it under Browse.",
      },
      {
        route: "/driver-applications",
        title: "Check, then decide",
        description:
          "Open an application to see the driver's details and ID. Approve it, ask for changes or reject it. The driver reads your reason. Hold one in the list to select several.",
      },
    ],
  },
  {
    key: "sos",
    title: "Respond to a driver SOS",
    summary: "Acknowledge, call the driver, then resolve with a note.",
    firstRun: true,
    needs: "sos",
    steps: [
      {
        route: "/respond",
        target: "respond-sos",
        title: "SOS comes first",
        description: "Reports from drivers who need help show up here, with any nobody has acknowledged at the top. Check here before anything else.",
      },
      {
        route: "/respond",
        title: "Acknowledge, then call",
        description:
          "Open the report and tap Acknowledge, so the driver knows someone is on it. Call driver and Open map are on the same screen. When it's over, resolve it with a note, which the driver sees.",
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
        route: "/profile",
        target: "profile-tour",
        title: "See any of this again",
        description: "Product tour has a short guide for each thing your role can do. Open it from your initials at the top of any tab.",
      },
    ],
  },
  {
    key: "support",
    title: "Answer a support case",
    summary: "Questions from drivers and advertisers.",
    needs: "support",
    steps: [
      {
        route: "/respond",
        target: "respond-support",
        title: "Open cases",
        description: "Questions from advertisers and drivers. All cases, at the end of the list, searches the older ones too.",
      },
      {
        route: "/respond",
        title: "Reply or leave a note",
        description: "In a case, the reply goes to the person who wrote. Switch to Team only for a note just we can see. Set the status, or take the case yourself, at the top.",
      },
    ],
  },
  {
    key: "finances",
    title: "Check the money",
    summary: "Wallets, Paystack and what needs fixing.",
    steps: [
      {
        route: "/finances",
        target: "money-tabs",
        title: "Everything about money",
        description: "Swipe along here for payouts, the ledger, wallets, invoices, Paystack and tool costs.",
      },
      {
        route: "/finances",
        title: "Fix problems first",
        description: "Overview lists what needs attention, such as a payout that failed or a payment that doesn't match. Tap one to go to where it's fixed.",
      },
    ],
  },
  {
    key: "payouts",
    title: "Set up driver payouts",
    summary: "Enter each driver's amount for the month.",
    steps: [
      {
        route: "/finances",
        target: "money-actions",
        title: "Start a payout run",
        description: "New payout run lists approved drivers with an M-Pesa number or bank account. Enter an amount for each and save. Nothing is paid yet.",
      },
      {
        route: "/finances",
        target: "money-tabs",
        title: "Then send them",
        description: "Saved amounts wait under Payouts. Someone allowed to send payouts ticks the drivers, checks the total and holds the button to send.",
      },
    ],
  },
  {
    key: "add-funds",
    title: "Add funds to an advertiser's wallet",
    summary: "Record a payment that didn't come through Paystack.",
    steps: [
      {
        route: "/finances",
        target: "money-tabs",
        title: "Use the Ledger",
        description:
          "Open Ledger here, then tap Record a transaction. Choose the advertiser, the type and the amount. Entries can't be edited later, so fix a mistake with an adjustment.",
      },
    ],
  },
  {
    key: "invoice",
    title: "Write a quote or invoice",
    summary: "For work paid outside the wallet.",
    steps: [
      {
        route: "/finances",
        target: "money-tabs",
        title: "Find them under Invoices",
        description: "Every quote and invoice we've written, with what's still owed. Tap New there to write one.",
      },
      {
        route: "/finances/documents/edit/new",
        target: "document-kind",
        title: "Invoice or quote",
        description: "Pick one, then fill in the customer and what you're charging for.",
      },
      {
        route: "/finances/documents/edit/new",
        target: "document-save",
        title: "Save it, then send it",
        description: "It stays a draft until you send it. After that it can't be edited, only voided and written again. Record the payment on the invoice when the money arrives.",
      },
    ],
  },
  {
    key: "announce",
    title: "Message drivers or advertisers",
    summary: "Send news to everyone, or to advertisers you choose.",
    steps: [
      {
        route: "/announcements",
        target: "announcements-tools",
        title: "What we've sent",
        description: "Each message shows how many people it reached. Tap New to write one.",
      },
      {
        route: "/announcements/new",
        target: "announcement-audience",
        title: "Choose who gets it",
        description: "Everyone sends to the apps you tick. Chosen advertisers goes only to the ones you pick. You'll see a preview, and confirm before it goes out.",
      },
    ],
  },
  {
    key: "advertisers",
    title: "Look up an advertiser",
    summary: "Their people, campaigns and activity.",
    steps: [
      {
        route: "/advertiser-orgs",
        target: "advertisers-search",
        title: "Find an advertiser",
        description: "Search by name. Open one to see its campaigns, its people and what they've done lately.",
      },
    ],
  },
  {
    key: "fleet",
    title: "Manage drivers and fleet partners",
    summary: "Their records, and the network map.",
    steps: [
      {
        route: "/drivers",
        target: "drivers-tools",
        title: "Drivers",
        description: "Search, or tap plus to add a driver. Open a record to edit it.",
      },
      {
        route: "/fleet",
        target: "fleet-tools",
        title: "Fleet partners",
        description: "The companies whose vehicles carry our screens. It works the same way.",
      },
      {
        route: "/map",
        title: "Network map",
        description: "Vehicles and their screens. The positions are simulated until real screens report in.",
      },
    ],
  },
  {
    key: "leads",
    title: "Follow up leads and sign-ups",
    summary: "People who wrote to us from the website.",
    steps: [
      {
        route: "/leads",
        target: "leads-tools",
        title: "Campaign leads",
        description: "Advertisers who asked about a campaign on the website. Hold one to select several and change their status.",
      },
      {
        route: "/waitlist",
        target: "waitlist-tools",
        title: "Waitlist",
        description: "People who joined the waitlist on the website.",
      },
      {
        route: "/media-kit",
        target: "mediaKit-tools",
        title: "Media kit requests",
        description: "Who asked for our media kit, so you can follow up.",
      },
    ],
  },
  {
    key: "team",
    title: "Add an ops teammate",
    summary: "Invite someone, and decide what they can open.",
    steps: [
      {
        route: "/team",
        target: "team-tools",
        title: "Invite someone",
        description: "Tap the button on the right, then give them a role. Tap a member to change theirs.",
      },
      {
        route: "/team/roles",
        target: "roles-tools",
        title: "Roles",
        description: "A role is a list of sections. Its members see only those, here and on the web.",
      },
    ],
  },
  {
    key: "audit",
    title: "See who did what",
    summary: "A record of every change.",
    steps: [
      {
        route: "/activity",
        target: "activity-kinds",
        title: "Activity",
        description: "Edits, decisions and new sign-ups, with who made them and when. Tap a filter to narrow it down.",
      },
    ],
  },
  {
    key: "settings",
    title: "Turn platform features on or off",
    summary: "Switches that change the apps for everyone.",
    needs: "settings/flags",
    steps: [
      {
        route: "/profile",
        target: "profile-switches",
        title: "Platform switches",
        description: "These change what every advertiser and driver sees straight away, so check before you flip one.",
      },
      {
        route: "/settings/pauses",
        title: "Pause switches",
        description: "In an emergency, stop payments, payouts, bookings or driver sign-ups here. You write a reason first, and Overview shows a notice until it is running again.",
      },
    ],
  },
]

/** With each step's page as what it needs, unless it says otherwise. */
export const TOUR_CHAPTERS: TourChapter[] = CHAPTERS.map((chapter) => ({
  ...chapter,
  steps: chapter.steps.map((step) => ({ needs: step.route?.slice(1), ...step })),
}))
