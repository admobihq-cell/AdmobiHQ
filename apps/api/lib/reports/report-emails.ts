import { exportFileName, formatKes, nairobiDay, sumNullable, toDayIso, type StatementRowDto } from "@workspace/ops-contracts"
import { flightRange } from "@workspace/ops-contracts/campaign-flight"

import { LEDGER_DAY, monthBounds, statementForMonth } from "@/lib/analytics/finance-queries"
import { getSupportEmail } from "@/lib/email/config"
import type { EmailAttachment } from "@/lib/email/send-email"
import type { Notice, SendSummary } from "@/lib/notifications/send-once"
import { unwrittenSpendKes } from "@/lib/payments/daily-spend"
import { flagLaunchedAt } from "@/lib/platform-flags"
import { prisma } from "@/lib/prisma"
import { appUrl } from "@/lib/reports/app-url"
import { addDays, campaignsThatRan, dayDate, firstRunDay, monthName, NOT_SAMPLE, playsBookedBetween, sampleLedgerOrgs, spendWrittenBefore } from "@/lib/reports/period"
import { memberCan, memberNow, reportRecipients } from "@/lib/reports/recipients"
import { counted, keepForGroup, lostMessages, SEND_FOR_MS, sendTwice } from "@/lib/reports/send-twice"

/** A missed run is made up for this many days after a campaign ends. */
const CAMPAIGN_REPORT_FOR_DAYS = 7
/** The monthly report goes on the 1st, or up to this day of the month if runs were missed. */
const MONTHLY_UNTIL_DAY = 5

const file = (name: string, bytes: Uint8Array): EmailAttachment => ({ filename: name, content: Buffer.from(bytes).toString("base64") })

/* ---- After each campaign ---- */

type Finished = { id: number; orgId: number; endsOn: string }
/** What makes one report the same message as before. */
const reportKey = (c: Finished, clerkUserId: string) => ({ kind: "campaign_wrap_up" as const, subject: `campaign:${c.id}:${c.endsOn}`, clerkUserId })

/** How many of these somebody hasn't had the report of yet. */
async function countWithoutReport(campaigns: Finished[]): Promise<number> {
  if (campaigns.length === 0) return 0
  const recipients = await reportRecipients([...new Set(campaigns.map((c) => c.orgId))], "campaign")
  const reports = campaigns.flatMap((c) => (recipients.get(c.orgId) ?? []).map((m) => ({ ...reportKey(c, m.clerkUserId), id: c.id })))
  const { finishedEmails } = await import("@/lib/notifications/send-once")
  const done = await finishedEmails(reports)
  return new Set(reports.filter((report) => !done.has(report)).map((report) => report.id)).size
}

/** Approved campaigns that ended in the last week, on or after the launch day, without those whose last days aren't charged yet. */
async function finishedCampaigns(today: string, launchDay: string, now: Date, orgIds?: number[]) {
  const rows = await prisma.campaign.findMany({
    where: {
      AND: NOT_SAMPLE,
      status: "approved",
      org_id: orgIds ? { in: orgIds } : { not: null },
      org: { deleted_at: null },
      starts_on: { not: null },
      ends_on: { gte: dayDate([addDays(today, -CAMPAIGN_REPORT_FOR_DAYS), launchDay].sort()[1]!), lt: dayDate(today) },
    },
    orderBy: [{ org_id: "asc" }, { id: "asc" }],
    select: { id: true, org_id: true, name: true, market: true, starts_on: true, ends_on: true, reviewed_at: true },
  })
  const ran = rows.filter((c) => firstRunDay(c) <= toDayIso(c.ends_on!))
  const ids = [...new Set(ran.map((c) => c.org_id!))]
  const skip = await sampleLedgerOrgs(ids)
  let waiting = 0
  const late: Finished[] = []
  for (const id of ids) {
    if (!skip.has(id) && (await unwrittenSpendKes(prisma, id, now)) > 0) {
      skip.add(id)
      waiting += 1
      // Waiting for one night is normal. Longer, and the report may never go.
      late.push(...ran.filter((c) => c.org_id === id && toDayIso(c.ends_on!) <= addDays(today, -2)).map((c) => ({ id: c.id, orgId: id, endsOn: toDayIso(c.ends_on!) })))
    }
  }
  const campaigns = ran.flatMap((c) =>
    skip.has(c.org_id!) ? [] : { id: c.id, orgId: c.org_id!, name: c.name, areas: c.market ?? "", startsOn: toDayIso(c.starts_on!), endsOn: toDayIso(c.ends_on!) },
  )
  return { campaigns, waiting, late: await countWithoutReport(late) }
}

async function campaignReportNotices(today: string, launchDay: string, now: Date, orgIds?: number[]): Promise<{ notices: Notice[]; waiting: number; late: number }> {
  const { campaigns, waiting, late } = await finishedCampaigns(today, launchDay, now, orgIds)
  const recipients = await reportRecipients([...new Set(campaigns.map((c) => c.orgId))], "campaign")
  const keep = keepForGroup<{ props: Record<string, unknown>; attachment: EmailAttachment }>()

  const make = async (c: (typeof campaigns)[number], canSeeMoney: boolean) => {
    const { campaignReportPdf, flightAsRange, loadCampaignReport } = await import("@/lib/reports/campaign-report")
    const data = await loadCampaignReport(
      { orgId: c.orgId, canSeeMoney, range: flightAsRange(c.startsOn, c.endsOn), filters: { campaignId: c.id }, today: now },
      { linked: true },
    )
    if (!data) throw new Error("No report")
    const { spentKes } = data.report.budget
    return {
      props: {
        campaignName: c.name, campaignId: c.id, areas: c.areas, dates: flightRange(c.startsOn, c.endsOn), attached: true,
        playsBooked: data.playsBooked, playsDelivered: data.playsDelivered, artwork: data.artwork.map((a) => a.name).join(", "),
        ...(canSeeMoney && spentKes !== null ? { spent: formatKes(spentKes) } : {}),
      },
      attachment: file(exportFileName("campaign report", c.name, "pdf"), await campaignReportPdf(data)),
    }
  }

  const notices = campaigns.flatMap((c) =>
    (recipients.get(c.orgId) ?? []).map(({ clerkUserId }): Notice => ({
      ...reportKey(c, clerkUserId), audience: "customer", orgId: c.orgId, campaignId: c.id,
      email: {
        replyTo: getSupportEmail(),
        build: async (to) => {
          // Asked now, not when the list was made: their role may have changed.
          const canSeeMoney = memberCan(await memberNow(c.orgId, clerkUserId), "billing:read")
          const { props, attachment } = await keep(String(c.id), canSeeMoney ? "money" : "plain", () => make(c, canSeeMoney))
          const [{ renderTemplate }, { CampaignWrapUp }] = await Promise.all([
            import("@/lib/email/render-template"),
            import("@/lib/email/templates/CampaignWrapUp"),
          ])
          return {
            subject: `Your campaign has finished: ${c.name}`,
            html: await renderTemplate(CampaignWrapUp, { name: to.firstName || "there", ...props }),
            attachments: [attachment],
          }
        },
      },
    })),
  )
  return { notices, waiting, late }
}

/* ---- Monthly ---- */

/** Organizations with anything to report: a campaign ran, money moved, or there is a balance. */
async function monthlyNotices(month: string): Promise<Notice[]> {
  const { start, end } = monthBounds(month)
  const ran = await campaignsThatRan(null, start, end)
  const ledger = await prisma.$queryRaw<{ org_id: number }[]>`
    SELECT t.org_id FROM wallet_transactions t JOIN advertiser_orgs o ON o.id = t.org_id
    WHERE o.deleted_at IS NULL AND ${LEDGER_DAY} <= ${end}::date
    GROUP BY t.org_id
    HAVING SUM(t.amount_kes) <> 0
      OR bool_or(${LEDGER_DAY} >= ${start}::date)`
  const all = [...new Set([...ran.map((c) => c.orgId), ...ledger.map((row) => row.org_id)])].sort((a, b) => a - b)
  const sample = await sampleLedgerOrgs(all)
  const orgIds = all.filter((id) => !sample.has(id))
  const recipients = await reportRecipients(orgIds, "monthly")
  const orgs = new Map((await prisma.advertiserOrg.findMany({ where: { id: { in: orgIds } }, select: { id: true, name: true } })).map((o) => [o.id, o.name.trim()]))

  const keepCampaigns = keepForGroup<{ rows: { name: string; startsOn: string; endsOn: string; playsBooked: number | null }[]; attachment: EmailAttachment }>()
  const keepMoney = keepForGroup<{ statement: StatementRowDto | null; attachment: EmailAttachment | null }>()

  const loadCampaigns = async (orgId: number) => {
    const mine = await campaignsThatRan([orgId], start, end)
    const plays = await playsBookedBetween(mine.map((c) => c.id), start, end)
    const rows = mine.map((c) => ({ name: c.name, startsOn: c.startsOn, endsOn: c.endsOn, playsBooked: plays.get(c.id) ?? null }))
    const { monthlyCampaignsPdf } = await import("@/lib/reports/monthly-report")
    return { rows, attachment: file(exportFileName("monthly report", month, "pdf"), await monthlyCampaignsPdf(orgs.get(orgId) ?? "", month, rows)) }
  }
  const loadMoney = async (orgId: number) => {
    const statement = await statementForMonth(orgId, month)
    if (!statement) return { statement: null, attachment: null }
    const { walletStatementPdf } = await import("@/lib/reports/wallet-statement")
    return { statement, attachment: file(exportFileName("wallet statement", month, "pdf"), await walletStatementPdf(orgId, statement)) }
  }

  return orgIds.flatMap((orgId) =>
    (recipients.get(orgId) ?? []).map(({ clerkUserId }): Notice => ({
      kind: "monthly_report", subject: `org:${orgId}:${month}`, audience: "customer", clerkUserId, orgId,
      email: {
        replyTo: getSupportEmail(),
        build: async (to) => {
          const canSeeMoney = memberCan(await memberNow(orgId, clerkUserId), "billing:read")
          const { rows, attachment } = await keepCampaigns(String(orgId), "all", () => loadCampaigns(orgId))
          const money = canSeeMoney ? await keepMoney(String(orgId), "all", () => loadMoney(orgId)) : null
          const [{ renderTemplate }, { ReportSummary }, { statementLines }] = await Promise.all([
            import("@/lib/email/render-template"),
            import("@/lib/email/templates/ReportSummary"),
            import("@/lib/reports/wallet-statement"),
          ])
          const plays = sumNullable(rows.map((c) => c.playsBooked))
          const title = `Your ${monthName(month)} report`
          const attachments = [attachment, ...(money?.attachment ? [money.attachment] : [])]
          return {
            subject: title,
            html: await renderTemplate(ReportSummary, {
              name: to.firstName || "there",
              title,
              intro: `Here is ${monthName(month)} for ${orgs.get(orgId) || "your organization"}. ${attachments.length > 1 ? "The campaign report and the wallet statement are attached." : "The report is attached."}`,
              rows: [
                { label: "Campaigns that ran", value: String(rows.length) },
                ...(plays === null ? [] : [{ label: "Plays booked", value: plays.toLocaleString("en-KE") }]),
                ...(money?.statement ? statementLines(money.statement) : []),
              ],
              campaigns: rows.map((c) => ({
                label: c.name,
                value: `${flightRange(c.startsOn, c.endsOn)}${c.playsBooked === null ? "" : `, ${c.playsBooked.toLocaleString("en-KE")} plays booked this month`}`,
              })),
              note: `These figures were read on ${nairobiDay(new Date())}. A payment that arrives late can still change them.`,
              cta: { label: "Open reports", href: appUrl("/reports") },
            }),
            attachments,
          }
        },
      },
    })),
  )
}

/* ---- The job ---- */

export type ReportsSummary = Partial<SendSummary> & {
  off?: true
  /** Organizations whose last days aren't charged yet. Their reports wait for the next run. */
  waitingForSpend?: number
  /** The night's finance job hasn't run this month, so the month's figures aren't final. */
  monthlyWaiting?: boolean
  failedSteps?: string[]
}

/** Daily at 09:30 Nairobi, after the night's finance job. Safe to run again: each email is in `notification_sends`. */
export async function runReportsDaily(now: Date = new Date()): Promise<ReportsSummary> {
  const stopAt = Date.now() + SEND_FOR_MS
  const launchedAt = await flagLaunchedAt("campaign_reports")
  if (!launchedAt) return { off: true }
  const today = nairobiDay(now)
  const launchDay = nairobiDay(launchedAt)
  const failedSteps: string[] = []
  const notices: Notice[] = []

  let waitingForSpend = 0
  try {
    const due = await campaignReportNotices(today, launchDay, now)
    notices.push(...due.notices)
    waitingForSpend = due.waiting
    if (due.late > 0) failedSteps.push(`${counted(due.late, "campaign report")} waiting (spend isn't written)`)
  } catch (error) {
    console.error("[reports] campaign reports failed:", error)
    failedSteps.push("campaign reports")
  }

  const firstOfMonth = `${today.slice(0, 7)}-01`
  const month = addDays(firstOfMonth, -1).slice(0, 7)
  const dayOfMonth = Number(today.slice(8))
  let monthlyWaiting = false
  if (dayOfMonth <= MONTHLY_UNTIL_DAY && month >= launchDay.slice(0, 7)) {
    try {
      const monthly = await monthlyNotices(month)
      if (await spendWrittenBefore(firstOfMonth)) notices.push(...monthly)
      else {
        monthlyWaiting = true
        if (dayOfMonth > 1 && monthly.length > 0) failedSteps.push(`${counted(monthly.length, "monthly report")} waiting (the finance job hasn't run this month)`)
      }
    } catch (error) {
      console.error("[reports] monthly reports failed:", error)
      failedSteps.push("monthly reports")
    }
  }

  const sent = await sendTwice(notices, {
    stopAt,
    recheck: async (chunk) => {
      const reports = chunk.filter((n) => n.kind === "campaign_wrap_up")
      const monthly = chunk.filter((n) => n.kind === "monthly_report")
      const orgsOf = (list: Notice[]) => [...new Set(list.map((n) => n.orgId!))]
      const still = new Set<string>()
      if (reports.length > 0) {
        for (const n of (await campaignReportNotices(today, launchDay, now, orgsOf(reports))).notices) still.add(`${n.subject}|${n.clerkUserId}`)
      }
      if (monthly.length > 0) {
        for (const [orgId, people] of await reportRecipients(orgsOf(monthly), "monthly")) for (const m of people) still.add(`org:${orgId}:${month}|${m.clerkUserId}`)
      }
      return chunk.filter((n) => still.has(`${n.subject}|${n.clerkUserId}`))
    },
  })
  return { ...sent, waitingForSpend, monthlyWaiting, failedSteps: [...failedSteps, ...lostMessages(sent)] }
}
