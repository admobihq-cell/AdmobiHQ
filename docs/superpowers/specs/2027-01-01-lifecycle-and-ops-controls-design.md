# Master build plan: the 11 features you picked

**Building:** 1, 3, 4, 5, 6, 7, 23, 24, 28, 29, 33, and 34 (export and user controls, no drag-and-drop).
**How this was made:** three agents read the real code, mapped every change and listed what could go wrong. Nothing is built yet.
**The other features:** the full 36-feature plan is saved beside this file as `all-36-features.md`.
**To start:** comment here, answer the questions below, then say "start".

---

# 1. Your answers needed

Each has my pick, so "go with your picks" is enough.

1. **SOS backup:** who gets alerted when nobody answers, day and night? I need a name and email, and ideally they have the ops app. Without texts, a sleeping person may miss it. *No pick: only you know this.*
2. **Skip review for copied artwork?** I said yes before. **I now say no.** Ops sees "same artwork as campaign #12" and approves in one tap. Skipping adds risk around payment for a small saving.
3. **Banned advertiser with a paid campaign running:** keep it running? *My pick: yes. Ops can cancel it separately.*
4. **Who can ban:** *my pick: admins only.* Holding a payout needs the payouts permission.
5. **Reports go to:** *my pick: team members only, chosen by the organization.*
6. **Money on shared report links:** *my pick: never shown.*
7. **Weekly summary:** *my pick: off by default.* Monthly and end-of-campaign reports are on.
8. **Online invoice payment:** *my pick: the full amount still owed, no part payments.*

---

# 2. What the mapping changed

- **Banning can't rely on the sign-in service alone.** A banned driver would lose the SOS button. We keep our own block, and SOS always works.
- **The SOS timer can't use our current daily jobs.** It needs delayed messages. I'll run a small trial of Vercel Queues first, with QStash as the fallback.
- **New artwork counts as live only when ops marks it loaded.** Approving alone would tell customers something untrue.
- **"Top up" becomes "Add budget".** "Top up" already means adding money to the account.
- **Wrap-up message and campaign report become one email.** Customers already get a credit notice that night.
- **Ending soon goes only to flights of 7 days or more.** On a 5-day flight it would arrive the day after "live".
- **No weekly summary for drivers.** There are no daily earnings to report yet.
- **Resetting two-step sign-in is dropped.** Sign-in has no password, so "sign out everywhere" is the useful control.
- **Invoice payment works only for customers with an organization at first.** A payment must belong to one today.

---

# 3. The features

## Feature 1. Campaign live, ending soon, wrap-up
- **People get:** email, phone alert and inbox note on day one, 3 days before the end, and the day after.
- **Wording:** "Your campaign starts today" with areas, days and plays booked. No taxi counts or views, because we don't have them.
- **Build:** a new daily job, `lifecycle_daily`, shown in Settings > Health.
- **Never twice:** a `notification_sends` table records each message before and after it goes. Failed ones retry up to 3 times.
- **Ops-booked customers** get the email with their booking link, since they have no login.
- **Watch for:**
  - Old campaigns all getting messages on the first run. A launch date stops this.
  - Dates moved: the new dates get a new message. Same dates approved again do not.
  - A campaign approved late is due "live" and "ending soon" together. Send only "live".
  - Cancelled minutes before sending: check again just before each send.
  - Nairobi midnight: compare days, never times.
  - Some send functions hide failures, so the record would wrongly say "sent".

## Feature 3. Duplicate, extend, add budget
- **Duplicate:** a new draft with everything copied except dates.
- **Extend:** starts the day after the last linked campaign ends.
- **Add budget:** a linked booking on the remaining days. The original's money and space stay untouched.
- **Where:** buttons on the campaign page, web and phone, opening the normal wizard. "Run it again" in emails opens Duplicate.
- **Reports:** linked campaigns appear together with combined plays and spend.
- **Build:** `continues_campaign_id` on campaigns and one copy route.
- **Watch for:**
  - Copying "paid" or "approved" marks by accident. Use a fixed list of fields, with a test that fails when a new field is added.
  - Double click making two drafts.
  - Artwork deleted since, or the area now full: say which, and keep the draft.
  - Extending a finished campaign: offer Duplicate instead.
  - Adding up reach across campaigns, which is never valid.
  - Days lost while an add-on waits for review. Put these first in the ops queue.
  - Original cancelled while its add-on runs: warn ops.
  - People who can draft but not pay: show "ask an admin to pay".

## Feature 4. Notification choices
- **Advertisers choose:** campaign updates, feedback requests, weekly summary, monthly report, campaign reports, win-back, product news. Email and phone separately.
- **Drivers choose:** product news and announcements.
- **Always on:** payments, refunds, campaign decisions, team access, support replies, SOS, payouts, security.
- **Inbox:** always keeps every message. Choices affect only email and phone alerts.
- **Where:** all four apps. This replaces the sample page that saves nothing.
- **Unsubscribe:** a link in every optional email, working without sign-in.
- **Weekly summary:** Mondays, only if something ran.
- **Watch for:**
  - Email scanners open links by themselves, so opening must never unsubscribe anyone. It needs a button press.
  - Announcements must respect the choice too, or "Product news" does nothing.
  - Removing the "low balance and auto-reload" row, which was never real.
  - Every row in the web inbox is labelled "Campaign" today. Fix the labels.

## Feature 5. Pay an invoice, answer a quote
- **People see:** an invoice page with Pay now, and a quote page with Accept or Decline and a reason. Web and phone.
- **After paying:** the invoice shows paid, ops sees it, and a receipt goes out. Ops still converts an accepted quote.
- **Main rule:** this money never touches the campaign balance.
- **Build:** link payments to billing documents, and give payment, refund and dispute handling a separate path for them.
- **Watch for (money, so the strictest tests):**
  - Today every payment becomes balance. Without the separate path, customers get the money twice.
  - Refunds and disputes would take it from the balance instead of the invoice.
  - A balance refund could be sent back against an invoice payment.
  - The same amount as an open top-up could reopen the wrong payment page.
  - Invoice voided, or bank payment recorded, while the page is open: always record the money and alert ops.
  - Payments under KES 3 are rounded up today. Refuse them instead.
  - Finance totals would count the fee but not the income.
  - Accepting an expired quote, or another organization's quote.
  - Messages saying "added to your balance" would be wrong here.
  - An invoice for a campaign doesn't pay for that campaign. The page must say so.

## Feature 6. Replace artwork while running
- **Customer:** Replace artwork, then Waiting, Approved, On screens, or Rejected with the reason.
- **Ops:** old and new side by side, approve or reject, then "Loaded on the screens". A filter and a count for each step.
- **The old ad stays** until ops marks the new one loaded.
- **Limits:** one open change per campaign, same shape, and a video no longer than the paid length.
- **Build:** a `campaign_creative_changes` table and its own locked steps. Normal editing of approved campaigns stays closed.
- **Watch for:**
  - Campaign cancelled or unapproved with a change open: close the change in the same step.
  - Two staff acting at once: the second is told it changed.
  - Campaigns on both taxis and bikes: replacing one must not leave the other without artwork.
  - Deleting a file that is waiting for review, or deleting the organization.
  - Ops seeing the old picture for 5 minutes because it is cached.
  - The mapping found no check of video length against the paid length anywhere. I'll confirm it, then check uploads too.

## Feature 7. Welcome, payout, feedback, win-back
- **Welcome:** advertisers when their organization is created, drivers when their profile is.
- **Payout email:** month, amount and reference, beside the existing phone alert.
- **Feedback:** 3 days after the end. A one-page form, score 1 to 5 and a comment, no login. A 1 or 2 alerts ops. Scores show on the ops campaign page.
- **Win-back:** 60 days after the last campaign, at most every 90 days, never to anyone who opted out.
- **Watch for:**
  - Two first requests at once sending two welcomes.
  - Deleting an organization creates a new one on the next visit, so key the welcome to the person.
  - Win-back must not go to someone with a campaign booked or in review.
  - It says "reply to this email", but that address can't receive. Set a real reply address.
  - A feedback link opened twice, or after it expires.

## Feature 23. Automatic reports
- **Monthly, per organization:** money in, spent, refunded, closing balance, campaigns run, and plays booked. Short summary in the email, full PDF attached.
- **After every campaign:** dates, areas, plays booked, spend and artwork, with the PDF. Sent the day after it ends.
- **Delivered plays** appear only when real data exists. Until then it says "delivery isn't measured yet".
- **Choose who gets each:** in Settings, with the owner and admins to start.
- **Share link:** read-only, 30 days, can be cancelled, no money, hidden from search engines.
- **Build:** a second job, `reports_daily`, so slow PDFs never delay messages. It runs after the nightly finance job.
- **Watch for:**
  - **Team members without billing access seeing money.** Check each person at send time.
  - All recipients visible in one email. Send one each.
  - Totals not matching the wallet: use the statement's own numbers.
  - Late payments changing a closed month: wait until spend is complete and print the "as of" date.
  - Showing 0 plays delivered when nothing was measured.
  - Sample data: skip it.
  - Time limit with many PDFs: stop early and continue on the next run.
  - Names with unusual characters breaking the PDF.
  - Deleted organizations: links stop working at once.

## Feature 24. Team access changes
- **Tell people when:** their role changes, they are removed, or ownership moves. For ownership, both people hear.
- **Watch for:** removed people can't open the inbox, so they get an email. Saving with no real change sends nothing.

## Feature 28. Ops logs an SOS for a driver who phones
- **Form, web and phone:** find a driver or type a name and phone, then type, what happened and the place.
- **Same alerts and screens**, marked "Logged by Jane". If the driver has an account they see it too, without the staff name.
- **Watch for:**
  - Double tap creating two emergencies.
  - The driver already has one open: show it first.
  - Callers with no account: hide "Reply to the driver" and show their number.
  - Privacy clean-up must also clear the typed place, name and phone.

## Feature 29. SOS escalation
- **3 minutes, no answer:** alert all ops staff again. **10 minutes:** alert the backup person.
- **Stops when** someone acknowledges, replies, resolves, or the driver cancels.
- **Ops sees** "Escalated at 14:03" on the list and report. The backup person is set in Settings.
- **Our safety doc says no escalation without a rota.** This changes that, so question 1 matters.
- **Watch for:**
  - Cancelled reports still escalating, because cancelling isn't marked as answered.
  - The alert sender hides failures. It must report them so the alert is tried again.
  - The timer failing must never block the SOS itself.
  - The same timer firing twice: only the first counts.
  - The driver seeing internal notes such as "backup alerted".

## Feature 33. Saved views
- **Example:** in Campaigns, pick Westlands, Waiting for review and This month. Save it as "Westlands to review". Next time, one click brings that list back, with today's results.
- **It saves the filter choices, not the results.** Private to each person. Rename, delete, or make one the default.
- **Where:** the ops lists on web and phone, and customer Reports.
- **First:** filters must live in the page address, which also makes them shareable. Campaigns also gets an area filter, which is missing today.
- **Watch for:**
  - A saved filter that no longer exists would show an empty list and look like "nothing waiting". Say which filter was dropped.
  - "Last 30 days" must stay relative, not freeze to today's dates.
  - Someone who lost access to a list.

## Feature 34a. Export every matching row
- **People see:** "Export all 1,240 matching" beside today's export of the visible page.
- **Limits:** 10,000 rows for CSV and Excel, 500 for PDF. Over that, it asks you to narrow the filters.
- **Safety:** same permission as the list, recorded in Activity, and refused if it can't be recorded.
- **Left out of files:** ID numbers, full payout numbers and internal notes.
- **Watch for:**
  - Asking for 500 rows today silently returns 20.
  - Rows repeated or skipped when two share the same time.
  - Drafts leaking into campaign exports.
  - Names that Excel would run as formulas, and garbled accents.
  - Large files being cut off. Send them in pieces.

## Feature 34b. User controls
- **New page per person** for advertisers and drivers: details, status, notes, history and the controls below. Also on each organization.
- **Ban and unban:** with a private reason and a message the person sees.
- **Suspend until a date:** ends by itself.
- **Suspend an organization:** no new campaigns or payments.
- **Hold payouts:** money isn't sent, but what we owe stays visible.
- **Sign out everywhere:** for a lost phone.
- **Send a warning:** a formal message kept in their history.
- **Restore a removed member**, and **resend an invitation**.
- **Move ownership** when the owner is gone or banned. Needs a typed reason.
- **Notes and timeline:** for staff only.
- **Spot repeat sign-ups:** flag a new account using a banned person's email or phone. It never blocks by itself.
- **Always works for a banned person:** SOS, support, receipts, refund requests, and exporting or deleting their data.
- **They see** a clear "Your account is restricted" screen with the reason and how to appeal.
- **Safety:** type the name to confirm, and everything is logged.
- **Left out:** signing in as a customer, and deleting people in bulk. Both are too risky for the gain.
- **Watch for:**
  - Other ways in: open pages, live updates, invitations, booking links and payment pages all need the check.
  - Blocks can take up to about a minute to reach everywhere. Say so on screen.
  - If sign-out fails, show "blocked, still signed in" with Try again.
  - Payment already open when an organization is suspended: keep the money as balance, don't start the campaign, tell finance.
  - A payout already prepared before the hold.
  - Banning the only owner: warn and offer to move ownership.
  - The same email as both advertiser and driver. Show both, act on one.
  - A suspended person whose date has passed must be let in without any job running.
  - Announcements and win-back emails must skip restricted people.

---

# 4. How the agents will build it

**Setup**
- Start from the latest `master`. The current branch is already merged.
- One shared folder, so **no more than three builders at once**, each with its own list of files.
- I hold the shared files myself: database, shared types, API client, route list, job list and permissions.
- I commit their work. No agent pushes, deploys, or touches the production database.

**Step 0. Foundation (one builder)**
- All database tables and columns in one migration, which only adds things. It goes on the development database.
- Shared types, the send record, the preference check, and email retries.
- A small trial of the delayed timer for SOS.

**Step 1. Three builders**
- **A, money:** feature 5 backend: payment, refunds and disputes together.
- **B, messages:** features 4 and 24, plus welcome and payout emails.
- **C, safety:** features 28 and 29.

**Step 2. Three builders**
- **A, campaigns:** feature 6, then feature 3, because they share screens.
- **B, lists:** filters in the address, then 33 and 34a.
- **C, access:** the restriction checks for 34b, in every way in.

**Step 3. Three builders**
- **A:** feature 5 screens, web and phone.
- **B:** features 1 and 23, then feedback and win-back.
- **C:** the 34b screens, web and phone.

**Step 4. Finish**
- Privacy export and clean-up for every new table, documentation, and the full test run.

**Checks after every step**
- Tests are written first for money, access and SOS.
- A second agent that didn't write the code reviews it against this plan. Money and access get another one that tries to break them.
- I run the tests one at a time, because they share a database.
- I check each screen in a browser: light, dark and phone width. Real-phone checks are yours.

**Delivery:** about seven pull requests, one per group, so you can review and release in parts.

---

# 5. Tests that must pass
- Paying an invoice adds nothing to the balance, even if Paystack tells us twice.
- A banned driver can still send an SOS.
- An answered SOS never escalates, and a repeated timer alerts once.
- Running a daily job twice sends nothing twice.
- A member without billing access never receives a money figure.
- Another organization's invoice, report or campaign is "not found".
- A suspended organization can't start a campaign by any route.
- The old ad keeps running until the new one is marked loaded.
- A copied campaign is never already paid or approved.

# 6. Release
- **Not live yet:** my notes say Vercel is blocked. This can be built and tested meanwhile, but not released.
- **Order:** database, then API, then web, then phone apps. You approve each one.
- **Switches:** customer-facing parts start off in Platform flags. The two jobs start with a launch date, so nobody gets old messages.
- **You set up:** one new secret for unsubscribe links, the timer service, and the SOS backup person.
- **Old phone apps** keep working. They just don't show the new buttons.

# 7. Still unknown
- How many emails go out per day, and our email provider's limit.
- Whether the delayed timer works on our Vercel plan. The trial answers this before anything relies on it.
- Whether production holds any sample data that reports must skip.
- How long a signed-out session really lasts. I'll test it.

---

# Addendum 2027-01-01: decisions, and holiday greetings

**Victor approved every "my pick"** (questions 2 to 8). Question 1: the SOS backup is **all ops admins**. At 10 minutes every admin gets a phone alert and an email, whatever their alert settings say. This replaces the "backup person" in feature 29, so there is nothing to set up.

**Added at Victor's request: holiday greetings.** The app sends a greeting on well-known holidays by email, phone alert and inbox, to advertisers and drivers.

- **Fixed dates:** New Year's Day (1 Jan), Labour Day (1 May), Madaraka Day (1 Jun), Mazingira Day (10 Oct), Mashujaa Day (20 Oct), Jamhuri Day (12 Dec), Christmas (25 Dec), Boxing Day (26 Dec).
- **Worked out each year:** Easter Sunday. One Easter greeting; none on Good Friday.
- **Need ops to confirm the date:** Ramadan, Eid al-Fitr, Eid al-Adha, Islamic New Year, Mawlid (moon sighting) and Diwali. Nothing goes out unconfirmed. Ops is reminded 7 days and 1 day before the expected date. Confirming on the day itself sends at once.
- **Email, phone and inbox:** New Year, Easter, Eid al-Fitr, Eid al-Adha, Jamhuri, Christmas. **Phone and inbox only:** the rest, so nobody gets too much email.
- **Off until ops turns them on:** Islamic New Year, Mawlid, Boxing Day.
- **Ops page** (Announcements > Holidays): the coming 12 months, with on/off, date, channels, who gets it, wording, preview, and "Add a holiday" for anything else. Wording changes carry to next year.
- **Never guess anyone's religion.** Everyone gets the same respectful wording. People can turn holiday greetings off.
- **Once only:** each holiday sends once a year, and a retry never repeats it to someone who got it. A missed day is not sent late.
- Each send appears in the normal announcement history.

# Addendum 2, 2027-01-01: holiday switches, repeats and pictures

The owner asked for:
- **A switch per holiday** in the ops list, so ops chooses which automatic greetings go out.
- **Holidays that aren't listed:** ops adds them, and can choose **Repeat every year**. Off means that year only. A repeated holiday keeps its day and month; 29 February becomes 28 February in other years.
- **Editing the message and the picture** of every greeting. Changes carry over to next year, like the wording does.
- **A picture library for ops**, used by automatic greetings and by announcements typed by hand:
  - Ops uploads a picture once, names it, searches, and picks it again. Uploading straight from an announcement also saves it there.
  - Shared by everyone with the `announcements` permission. Separate from advertisers' files: ops never picks from an organization's library here.
  - Pictures only (JPEG, PNG, WebP). No video and no folders in the first version.
  - Removing a picture hides it from the library. Messages already sent keep showing it. One that a coming greeting uses says so first.
  - The picture shows in the inbox, the phone alert where the phone supports it, and the email, each with a short description for people who can't see it. A message must make sense without its picture.
