import type { IconName } from "@workspace/mobile-ui"

export type Section = {
  /** Also the route under `/(ops)/`, which decides who may open it (`opsScreenRule`). */
  route: string
  label: string
  icon: IconName
}

/**
 * Everything Browse lists. Campaigns, Money, SOS and Support aren't here: whoever may open one always
 * has it as a tab.
 */
export const SECTION_GROUPS: { title: string; sections: Section[] }[] = [
  {
    title: "People and partners",
    sections: [
      { route: "drivers", label: "Drivers", icon: "users" },
      { route: "fleet", label: "Fleet partners", icon: "truck" },
      { route: "leads", label: "Campaign leads", icon: "volume-2" },
      { route: "driver-applications", label: "Driver applications", icon: "clipboard" },
      { route: "advertiser-orgs", label: "Advertiser organisations", icon: "briefcase" },
      { route: "users", label: "Users", icon: "user" },
    ],
  },
  {
    title: "Outreach and content",
    sections: [
      { route: "waitlist", label: "Waitlist", icon: "mail" },
      { route: "media-kit", label: "Media kit requests", icon: "file" },
      { route: "announcements", label: "Announcements", icon: "send" },
      { route: "media", label: "Media Manager", icon: "image" },
      { route: "content", label: "Content", icon: "book-open" },
    ],
  },
  {
    title: "Dashboards",
    sections: [
      { route: "dashboards/campaigns", label: "Campaigns", icon: "bar-chart-2" },
      { route: "dashboards/fleet", label: "Fleet", icon: "truck" },
      { route: "dashboards/advertisers", label: "Advertisers", icon: "briefcase" },
      { route: "dashboards/support", label: "Support", icon: "life-buoy" },
    ],
  },
  {
    title: "Network and team",
    sections: [
      { route: "map", label: "Network map", icon: "map" },
      { route: "team", label: "Team and roles", icon: "shield" },
      { route: "activity", label: "Activity", icon: "clock" },
    ],
  },
  {
    title: "Settings",
    sections: [
      { route: "settings/pauses", label: "Pause switches", icon: "pause-circle" },
      { route: "settings/health", label: "System health", icon: "activity" },
      { route: "settings/company", label: "Company and billing", icon: "file-text" },
      { route: "settings/integrations", label: "Integrations", icon: "layers" },
    ],
  },
]
