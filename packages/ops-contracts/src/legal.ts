/**
 * The published legal documents, as plain data. The website (/privacy, /terms) and the phone apps
 * (/legal/*) render the same text from here, so a promise never reads differently in one of them.
 * What we hold and for how long comes from `privacy.ts`, which the retention job also reads.
 */
import {
  DATA_CATEGORIES,
  DATA_PROCESSORS,
  DATA_RIGHTS,
  LAWFUL_BASIS_LABELS,
  ODPC,
  PRIVACY_CONTACT_EMAIL,
  PRIVACY_POLICY_UPDATED,
  type DataSubject,
} from "./privacy"

export type LegalEntry = { term: string; text: string }

export type LegalBlock =
  | { kind: "text"; text: string }
  /** Bullets that open with a bold term. */
  | { kind: "list"; items: LegalEntry[] }
  /** Titled groups of labelled lines. */
  | { kind: "groups"; items: { title: string; note: string; entries: LegalEntry[] }[] }
  | { kind: "table"; columns: string[]; rows: string[][] }

export type LegalDocument = {
  /** Also the website's path. */
  slug: "privacy" | "terms"
  title: string
  intro: string
  sections: { heading: string; blocks: LegalBlock[] }[]
}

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

const text = (value: string): LegalBlock => ({ kind: "text", text: value })

export const PRIVACY_POLICY: LegalDocument = {
  slug: "privacy",
  title: "Privacy policy",
  intro:
    "What personal data Admobi holds, what it actually is, why we need it, how long we keep it, who helps us process it, and how to use your rights under the Kenya Data Protection Act, 2019.",
  sections: [
    {
      heading: "Who we are",
      blocks: [
        text(
          `Admobi Media (“Admobi”, “we”), based in Nairobi, Kenya, runs a moving-billboard advertising network: advertisers book campaigns, and drivers carry the ads on their vehicles. Admobi is the data controller for the personal data described here. For anything about your data, email ${PRIVACY_CONTACT_EMAIL}.`,
        ),
      ],
    },
    {
      heading: "Who and what this covers",
      blocks: [
        text(
          "This policy covers everyone whose data we handle — advertisers and their teams, drivers and fleet partners, and visitors to admobihq.com — across the website, the advertiser app, the driver app, and our iOS and Android apps. It explains, in plain language, what each kind of data actually is, why we hold it, the lawful basis under the Kenya Data Protection Act, 2019, and how long we keep it.",
        ),
      ],
    },
    {
      heading: "The data we hold, and what it is",
      blocks: [
        {
          kind: "groups",
          items: DATA_CATEGORIES.map((category) => ({
            title: category.title,
            note: category.subjects.map((s) => SUBJECT_LABELS[s]).join(", "),
            entries: [
              { term: "What it is", text: category.what },
              { term: "Why we hold it", text: category.why },
              { term: "Lawful basis", text: category.basis.map((b) => LAWFUL_BASIS_LABELS[b]).join("; ") },
              { term: "How long", text: category.retention },
            ],
          })),
        },
        text(
          "We do not sell personal data, use it for automated decisions that significantly affect you, or collect more than each purpose needs. We track a driver's location only while an SOS is open — never at other times.",
        ),
      ],
    },
    {
      heading: "Who processes it for us, and where",
      blocks: [
        text(
          "We use these service providers. They process data only on our instructions, under their data processing terms, and receive only what their job needs.",
        ),
        {
          kind: "table",
          columns: ["Provider", "What for", "Where data is stored"],
          rows: DATA_PROCESSORS.map((p) => [p.name, p.purpose, p.location]),
        },
        text(
          "Because most of these providers store data outside Kenya, using Admobi involves transferring personal data abroad, as section 48 of the Data Protection Act allows where appropriate safeguards are in place. We choose providers with strong security and contractual data-protection commitments, and keep the most sensitive items — driver identity documents — in private storage that can only be opened through our own access-controlled service.",
        ),
      ],
    },
    {
      heading: "How we keep it safe",
      blocks: [
        text(
          `All traffic is encrypted in transit. Driver documents, SOS photos and ad creatives sit in private storage with no public link and are only shown after we check you are allowed to see them. Access tokens are stored as one-way hashes. Our staff see personal data only where their role needs it, and every sensitive action is logged. If a breach puts your data at risk, we will notify the ${ODPC.name} within 72 hours of learning of it and tell affected people without undue delay.`,
        ),
      ],
    },
    {
      heading: "Your rights",
      blocks: [
        text("Under section 26 of the Data Protection Act you have the right to:"),
        { kind: "list", items: DATA_RIGHTS.map((r) => ({ term: r.right, text: r.how })) },
        text(
          `You can also email ${PRIVACY_CONTACT_EMAIL}. We respond promptly and within the time limits set by the Data Protection (General) Regulations, 2021, and may ask you to confirm your identity first so we never hand your data to someone else. If you're unhappy with our answer, you can complain to the ${ODPC.name}.`,
        ),
      ],
    },
    {
      heading: "Children",
      blocks: [
        text(
          "Admobi is for businesses and adult drivers. We don't knowingly collect data from anyone under 18; if you think we have, contact us and we'll delete it.",
        ),
      ],
    },
    {
      heading: "Cookies",
      blocks: [
        text(
          "Our website uses error-tracking (Sentry) to help us find and fix bugs; on admobihq.com we also use Google Analytics and Microsoft Clarity (which records anonymised page interactions such as clicks and scrolling) to understand site traffic. These are optional and only run if you accept them in the cookie banner — if you choose “Essential only,” none of them load. We also use Vercel Web Analytics, which does not use cookies or store any identifier about you, so it isn't affected by your choice. You can change your choice at any time by clearing your browser's site data and reloading the page.",
        ),
      ],
    },
    {
      heading: "Changes and contact",
      blocks: [
        text(
          `We'll update this page when what we collect or how we use it changes, and tell account holders about significant changes in the app or by email. Last updated ${updated}. Questions: ${PRIVACY_CONTACT_EMAIL}.`,
        ),
      ],
    },
  ],
}

export const TERMS_OF_USE: LegalDocument = {
  slug: "terms",
  title: "Terms of use",
  intro:
    "By using admobihq.com you agree to the following terms. Programme-specific contracts apply once you are onboarded.",
  sections: [
    {
      heading: "Website use",
      blocks: [
        text(
          "Content on this site is provided for information about Admobi programmes. Do not misuse the site, attempt unauthorised access, or scrape content in violation of our robots policy.",
        ),
      ],
    },
    {
      heading: "Enquiries and programmes",
      blocks: [
        text(
          "Submitting a form does not create a binding contract. Campaign, fleet, and driver terms are confirmed separately in writing before hardware install or media flights.",
        ),
      ],
    },
    {
      heading: "Accuracy",
      blocks: [
        text(
          "Specifications, reach figures, and city rollout details may change. Final terms appear in signed agreements and the media kit issued to approved partners.",
        ),
      ],
    },
    {
      heading: "Driver profile and document submission",
      blocks: [
        text(
          "Drivers completing the profile-setup process submit personal information and documents (including a National ID, a photo, and tax and payout details) for identity verification and compliance review. Submitting these documents does not guarantee approval — our team reviews every submission for accuracy and legitimacy before granting dashboard access. Submitting false, altered, or fraudulent documents may result in rejection of your application or suspension of your account. If your application is rejected or sent back for changes, you may correct and resubmit it.",
        ),
      ],
    },
    {
      heading: "Governing law",
      blocks: [text("These terms are governed by the laws of Kenya. For questions, contact admobihq@gmail.com.")],
    },
  ],
}

/** Every published document. Add one here and the apps list it. */
export const LEGAL_DOCUMENTS: readonly LegalDocument[] = [PRIVACY_POLICY, TERMS_OF_USE]

const LINKS = new RegExp(`([\\w.+-]+@[\\w-]+(?:\\.[\\w-]+)+|${ODPC.name.replace(/[()]/g, "\\$&")})`)

/** Splits a paragraph so addresses and the regulator's name can be tapped. */
export function legalTextParts(value: string): { text: string; href?: string }[] {
  return value
    .split(LINKS)
    .filter(Boolean)
    .map((part) => {
      if (part === ODPC.name) return { text: part, href: ODPC.website }
      return LINKS.test(part) ? { text: part, href: `mailto:${part}` } : { text: part }
    })
}
