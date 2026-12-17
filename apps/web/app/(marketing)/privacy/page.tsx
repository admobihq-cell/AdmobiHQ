import {
  DATA_CATEGORIES,
  DATA_PROCESSORS,
  DATA_RIGHTS,
  LAWFUL_BASIS_LABELS,
  ODPC,
  PRIVACY_CONTACT_EMAIL,
  PRIVACY_POLICY_UPDATED,
  type DataSubject,
} from "@workspace/ops-contracts"

import { LegalPage } from "@/components/landing/legal-page"
import { pageMetadata } from "@/lib/seo/site"

export const metadata = pageMetadata({
  title: "Privacy policy",
  description:
    "What personal data Admobi holds about advertisers, drivers and visitors, why, for how long, who processes it, and your rights under the Kenya Data Protection Act, 2019.",
  path: "/privacy",
})

const SUBJECT_LABELS: Record<DataSubject, string> = {
  advertiser: "Advertisers",
  driver: "Drivers",
  visitor: "Website visitors",
}

const updated = new Date(`${PRIVACY_POLICY_UPDATED}T00:00:00Z`).toLocaleDateString("en-KE", {
  day: "numeric",
  month: "long",
  year: "numeric",
  timeZone: "UTC",
})

const link = "font-medium text-foreground underline underline-offset-4"

function Mail() {
  return (
    <a href={`mailto:${PRIVACY_CONTACT_EMAIL}`} className={link}>
      {PRIVACY_CONTACT_EMAIL}
    </a>
  )
}

const sections = [
  {
    heading: "Who we are",
    body: (
      <p>
        Admobi Media (&ldquo;Admobi&rdquo;, &ldquo;we&rdquo;), based in Nairobi, Kenya, runs a
        moving-billboard advertising network: advertisers book campaigns, and drivers carry the ads
        on their vehicles. Admobi is the data controller for the personal data described here. For
        anything about your data, email <Mail />.
      </p>
    ),
  },
  {
    heading: "Who and what this covers",
    body: (
      <p>
        This policy covers everyone whose data we handle — advertisers and their teams, drivers and
        fleet partners, and visitors to admobihq.com — across the website, the advertiser app, the
        driver app, and our iOS and Android apps. It explains, in plain language, what each kind of
        data actually is, why we hold it, the lawful basis under the Kenya Data Protection Act, 2019,
        and how long we keep it.
      </p>
    ),
  },
  {
    heading: "The data we hold, and what it is",
    body: (
      <div className="space-y-6">
        {DATA_CATEGORIES.map((category) => (
          <div key={category.id} className="space-y-2 border-l-2 border-border pl-4">
            <p className="font-semibold text-foreground">
              {category.title}{" "}
              <span className="text-xs font-normal text-muted-foreground">
                · {category.subjects.map((s) => SUBJECT_LABELS[s]).join(", ")}
              </span>
            </p>
            <dl className="grid gap-x-4 gap-y-1.5 text-sm sm:grid-cols-[8rem_1fr]">
              <dt className="font-medium text-foreground">What it is</dt>
              <dd>{category.what}</dd>
              <dt className="font-medium text-foreground">Why we hold it</dt>
              <dd>{category.why}</dd>
              <dt className="font-medium text-foreground">Lawful basis</dt>
              <dd>{category.basis.map((b) => LAWFUL_BASIS_LABELS[b]).join("; ")}</dd>
              <dt className="font-medium text-foreground">How long</dt>
              <dd>{category.retention}</dd>
            </dl>
          </div>
        ))}
        <p>
          We do not sell personal data, use it for automated decisions that significantly affect you,
          or collect more than each purpose needs. We track a driver&apos;s location only while an SOS
          is open — never at other times.
        </p>
      </div>
    ),
  },
  {
    heading: "Who processes it for us, and where",
    body: (
      <div className="space-y-4">
        <p>
          We use these service providers. They process data only on our instructions, under their
          data processing terms, and receive only what their job needs.
        </p>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead>
              <tr className="border-b border-border text-foreground">
                <th className="py-2 pr-4 font-semibold">Provider</th>
                <th className="py-2 pr-4 font-semibold">What for</th>
                <th className="py-2 font-semibold">Where data is stored</th>
              </tr>
            </thead>
            <tbody>
              {DATA_PROCESSORS.map((p) => (
                <tr key={p.name} className="border-b border-border/60 align-top">
                  <td className="py-2 pr-4 font-medium text-foreground">{p.name}</td>
                  <td className="py-2 pr-4">{p.purpose}</td>
                  <td className="py-2">{p.location}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p>
          Because most of these providers store data outside Kenya, using Admobi involves
          transferring personal data abroad, as section 48 of the Data Protection Act allows where
          appropriate safeguards are in place. We choose providers with strong security and
          contractual data-protection commitments, and keep the most sensitive items — driver
          identity documents — in private storage that can only be opened through our own
          access-controlled service.
        </p>
      </div>
    ),
  },
  {
    heading: "How we keep it safe",
    body: (
      <p>
        All traffic is encrypted in transit. Driver documents, SOS photos and ad creatives sit in
        private storage with no public link and are only shown after we check you are allowed to see
        them. Access tokens are stored as one-way hashes. Our staff see personal data only where their
        role needs it, and every sensitive action is logged. If a breach puts your data at risk, we
        will notify the {ODPC.name} within 72 hours of learning of it and tell affected people
        without undue delay.
      </p>
    ),
  },
  {
    heading: "Your rights",
    body: (
      <div className="space-y-3">
        <p>Under section 26 of the Data Protection Act you have the right to:</p>
        <ul className="list-disc space-y-1.5 pl-5">
          {DATA_RIGHTS.map((r) => (
            <li key={r.right}>
              <span className="font-medium text-foreground">{r.right}</span> — {r.how}
            </li>
          ))}
        </ul>
        <p>
          You can also email <Mail />. We respond promptly and within the time limits set by the Data
          Protection (General) Regulations, 2021, and may ask you to confirm your identity first so we
          never hand your data to someone else. If you&apos;re unhappy with our answer, you can
          complain to the{" "}
          <a href={ODPC.website} target="_blank" rel="noreferrer" className={link}>
            {ODPC.name}
          </a>
          .
        </p>
      </div>
    ),
  },
  {
    heading: "Children",
    body: (
      <p>
        Admobi is for businesses and adult drivers. We don&apos;t knowingly collect data from anyone
        under 18; if you think we have, contact us and we&apos;ll delete it.
      </p>
    ),
  },
  {
    heading: "Cookies",
    body: (
      <p>
        Our website uses error-tracking (Sentry) to help us find and fix bugs; on admobihq.com we
        also use Google Analytics and Microsoft Clarity (which records anonymised page interactions
        such as clicks and scrolling) to understand site traffic. These are optional and only run if
        you accept them in the cookie banner — if you choose &ldquo;Essential only,&rdquo; none of
        them load. We also use Vercel Web Analytics, which does not use cookies or store any
        identifier about you, so it isn&apos;t affected by your choice. You can change your choice at
        any time by clearing your browser&apos;s site data and reloading the page.
      </p>
    ),
  },
  {
    heading: "Changes and contact",
    body: (
      <p>
        We&apos;ll update this page when what we collect or how we use it changes, and tell account
        holders about significant changes in the app or by email. Last updated {updated}. Questions:{" "}
        <Mail />.
      </p>
    ),
  },
]

export default function PrivacyPage() {
  return (
    <LegalPage
      title="Privacy policy"
      intro="What personal data Admobi holds, what it actually is, why we need it, how long we keep it, who helps us process it, and how to use your rights under the Kenya Data Protection Act, 2019."
      sections={sections}
    />
  )
}
