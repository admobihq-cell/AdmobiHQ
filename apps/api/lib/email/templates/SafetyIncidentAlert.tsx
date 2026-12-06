import * as React from "react"
import { Link, Section, Text } from "react-email"

import {
  Callout,
  CTAButton,
  DetailsCard,
  EmailLayout,
  emailStyles,
  Hero,
} from "@workspace/email"

/**
 * The admin alert for a driver SOS. Kept separate from AdminAlert rather than
 * added as another `type`: that template's copy is built around anonymous
 * marketing-site form submissions ("A new submission arrived on the marketing
 * site"), and every field an SOS actually needs — a tappable phone number, a
 * map link, severity — is absent from it. The two would fight.
 */
interface SafetyIncidentAlertProps {
  incidentId: number
  driverName: string
  driverPhone?: string | null
  type: string
  severity: string
  description?: string | null
  /** Google Maps link, or null when the device had no fix. */
  mapsUrl?: string | null
  /** Absolute ops URL — build it with reviewUrl() from AdminAlert.tsx. */
  opsUrl?: string
}

function titleCase(value: string): string {
  return value
    .split("_")
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
    .join(" ")
}

export const SafetyIncidentAlert = ({
  incidentId,
  driverName,
  driverPhone,
  type,
  severity,
  description,
  mapsUrl,
  opsUrl,
}: SafetyIncidentAlertProps) => {
  const reportedAt = new Date().toLocaleString("en-KE", {
    timeZone: "Africa/Nairobi",
    dateStyle: "medium",
    timeStyle: "short",
  })

  const rows = [
    { label: "Driver", value: driverName },
    ...(driverPhone
      ? [
          {
            label: "Phone",
            value: (
              <Link href={`tel:${driverPhone}`} style={emailStyles.link}>
                {driverPhone}
              </Link>
            ),
          },
        ]
      : []),
    { label: "Severity", value: titleCase(severity) },
    ...(description ? [{ label: "What they said", value: description }] : []),
    {
      label: "Location",
      value: mapsUrl ? (
        <Link href={mapsUrl} style={emailStyles.link}>
          Open in Google Maps
        </Link>
      ) : (
        "Unavailable — the device had no fix when the report was filed."
      ),
    },
    { label: "Reported", value: `${reportedAt} EAT` },
  ]

  return (
    <EmailLayout preview={`SOS #${incidentId} — ${titleCase(type)} reported by ${driverName}`}>
      <Hero
        headline={`SOS — ${titleCase(type)}`}
        tone="ink"
        status={{ tone: "danger", label: "Needs a response" }}
      />

      <Section style={emailStyles.body}>
        <Text style={emailStyles.paragraph}>
          A driver has reported a safety incident from the Admobi driver app.
          Acknowledge it in ops so they know someone has seen it, then call them.
        </Text>

        <DetailsCard rows={rows} />

        <Callout tone="warning">
          Internal alert from the Admobi driver app. Admobi is not an emergency
          service — if the driver needs police, ambulance, or fire, they should
          call 999.
        </Callout>
      </Section>

      {opsUrl ? (
        <Section style={emailStyles.cta}>
          <CTAButton href={opsUrl}>Respond in ops</CTAButton>
        </Section>
      ) : (
        <Section style={{ height: "16px" }} />
      )}
    </EmailLayout>
  )
}
