import { useState } from "react"
import { Card, CardHeader, Divided, InfoRow, Row } from "@workspace/mobile-ui"
import { payoutDestinationLabel, type DriverProfileDto } from "@workspace/ops-contracts"

import { DocumentThumb } from "@/components/profile-setup/document-thumb"
import { DocumentViewer } from "@/components/settings/document-viewer"
import { DOCUMENT_LABELS, lastFour } from "@/lib/driver-documents"
import { shortDate } from "@/lib/driver-payouts"

/** What the driver sent for checking. Numbers are shortened; `full` spells them out for the last look before sending. */
export function SubmittedDetails({ profile, full = false }: { profile: DriverProfileDto; full?: boolean }) {
  const [viewing, setViewing] = useState<{ id: number; title: string } | null>(null)
  const number = (value: string | null) => (full ? (value ?? "Not added") : lastFour(value))
  const payout = !full
    ? payoutDestinationLabel(profile)
    : profile.payout_method === "mpesa"
      ? `M-Pesa ${profile.payout_mpesa_msisdn ?? ""}`
      : profile.payout_method === "bank"
        ? `${profile.payout_bank_name ?? "Bank"} ${profile.payout_bank_account ?? ""}`
        : null
  return (
    <>
      <Card flush>
        <Divided>
          <InfoRow label="Full name" value={profile.full_name ?? "Not added"} />
          <InfoRow label="Phone" value={profile.phone ?? "Not added"} />
          <InfoRow label="City" value={profile.city ?? "Not added"} />
          <InfoRow label="National ID" value={number(profile.national_id_number)} />
          <InfoRow label="KRA PIN" value={number(profile.kra_pin)} />
          <InfoRow label="Paid to" value={payout ?? "Not added"} />
        </Divided>
      </Card>
      {profile.documents.length ? (
        <Card flush>
          <CardHeader title="Documents" />
          <Divided inset={70}>
            {profile.documents.map((doc) => (
              <Row
                key={doc.id}
                tile={<DocumentThumb id={doc.id} size={44} />}
                title={DOCUMENT_LABELS[doc.type] ?? doc.type}
                detail={`Added ${shortDate(doc.created_at)}`}
                accessibilityLabel={`Open ${DOCUMENT_LABELS[doc.type] ?? doc.type}`}
                onPress={() => setViewing({ id: doc.id, title: DOCUMENT_LABELS[doc.type] ?? doc.type })}
              />
            ))}
          </Divided>
        </Card>
      ) : null}
      {viewing ? <DocumentViewer id={viewing.id} title={viewing.title} onClose={() => setViewing(null)} /> : null}
    </>
  )
}
