import { render } from "react-email"
import { describe, expect, it } from "vitest"

import { AdvertiserReengagement } from "@/lib/email/templates/AdvertiserReengagement"
import { AdvertiserWelcome } from "@/lib/email/templates/AdvertiserWelcome"
import { CampaignFeedback } from "@/lib/email/templates/CampaignFeedback"
import { CampaignLive } from "@/lib/email/templates/CampaignLive"
import { CampaignWrapUp } from "@/lib/email/templates/CampaignWrapUp"
import { DriverPayout } from "@/lib/email/templates/DriverPayout"
import { DriverWelcome } from "@/lib/email/templates/DriverWelcome"
import { FlightEndingSoon } from "@/lib/email/templates/FlightEndingSoon"
import { MediaKitDelivery } from "@/lib/email/templates/MediaKitDelivery"
import { OrgDeleted } from "@/lib/email/templates/OrgDeleted"

describe("new lifecycle emails", () => {
  it("AdvertiserWelcome greets by name and links to starting a campaign", async () => {
    const html = await render(<AdvertiserWelcome name="Amina" />)
    expect(html).toContain("Welcome to Admobi")
    expect(html).toContain("Amina")
    expect(html).toContain("/campaigns/new")
    expect(html).toContain("https://admobihq.com/email/hero-welcome.jpg")
  })

  it("DriverWelcome greets by name and points at the driver app", async () => {
    const html = await render(<DriverWelcome name="Joseph" />)
    expect(html).toContain("Joseph")
    expect(html).toContain("https://driver.admobihq.com")
    expect(html).toContain("https://admobihq.com/email/hero-welcome.jpg")
  })

  it("CampaignLive shows what was booked, never taxis or views, and links to the campaign", async () => {
    const html = await render(
      <CampaignLive name="Amina" campaignName="Festive Push" campaignId={42} startsToday areas="CBD, Westlands" dates="8 – 21 Dec" days={14} playsBooked={12600} />,
    )
    expect(html).toContain("Your campaign starts today")
    expect(html).toContain("Festive Push")
    expect(html).toContain(">12,600<")
    expect(html).not.toMatch(/taxis|impressions/i)
    expect(html).toContain("/campaigns/42")
    expect(html).toContain("https://admobihq.com/email/hero-live.jpg")
  })

  it("CampaignWrapUp lists what was booked, says delivery isn't measured, and offers to run it again", async () => {
    const html = await render(
      <CampaignWrapUp
        name="Amina"
        campaignName="Festive Push"
        campaignId={42}
        areas="Westlands"
        dates="8 – 21 Dec"
        playsBooked={12600}
        playsDelivered={null}
      />,
    )
    expect(html).toContain("12,600")
    expect(html).toContain("measured yet")
    expect(html).not.toContain("KES")
    expect(html).toContain("Westlands")
    expect(html).toContain("Run it again")
    expect(html).toContain("/reports/campaigns/42")
    expect(html).toContain("/campaigns/42?copy=duplicate")
  })

  it("DriverPayout names the stage in words and shows the amount and reference", async () => {
    const html = await render(
      <DriverPayout name="Joseph" amount="KES 4,200" period="1–7 Dec" reference="PAY-77" />,
    )
    expect(html).toContain("KES 4,200")
    expect(html).toContain("PAY-77")
    expect(html).toContain("Paid")
  })

  it("FlightEndingSoon states the end date", async () => {
    const html = await render(
      <FlightEndingSoon name="Amina" campaignName="Festive Push" campaignId={42} endsOn="21 Dec 2026" />,
    )
    expect(html).toContain("21 Dec 2026")
    expect(html).toContain("Run it again")
  })

  it("CampaignFeedback links to the feedback form", async () => {
    const html = await render(
      <CampaignFeedback name="Amina" campaignName="Festive Push" feedbackUrl="https://admobihq.com/feedback/abc" />,
    )
    expect(html).toContain("https://admobihq.com/feedback/abc")
  })

  it("AdvertiserReengagement mentions the last campaign only when there is one", async () => {
    const withLast = await render(<AdvertiserReengagement name="Amina" lastCampaignName="Festive Push" />)
    const without = await render(<AdvertiserReengagement name="Amina" />)
    expect(withLast).toContain("Festive Push")
    expect(without).not.toContain("undefined")
  })

  it("OrgDeleted says who deleted what and what members lose", async () => {
    const html = await render(<OrgDeleted orgName="Sunrise Foods" actorName="Amina" when="17 Dec 2026" />)
    expect(html).toContain("Sunrise Foods")
    expect(html).toContain("Amina")
    expect(html).toContain("no longer have access")
  })

  it("MediaKitDelivery greets by name and says the PDF is attached", async () => {
    const html = await render(<MediaKitDelivery name="Amina" />)
    expect(html).toContain("Amina")
    expect(html).toContain("PDF")
    expect(html).toContain("https://admobihq.com/start-campaign")
  })
})
