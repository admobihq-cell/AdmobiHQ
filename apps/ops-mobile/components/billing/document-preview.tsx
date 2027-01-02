import { useQuery, type QueryKey } from "@tanstack/react-query"
import { ActivityIndicator, Modal, View } from "react-native"
import { LoadError, StackHeader, useUi } from "@workspace/mobile-ui"
import { billingDocumentInputSchema, isPdfBase64, previewable, type BillingDocumentInput } from "@workspace/ops-contracts"

import { PdfView } from "@/components/billing/pdf-view"
import { blobToBase64 } from "@/lib/export-list"
import { formatOpsError } from "@/lib/format-error"
import { API_URL, useOpsClient } from "@/lib/ops-client"

/** The real PDF the customer would get, from the form as it stands. Blanks are filled with placeholders. Mounted only while open. */
export function DocumentPreview({ id, input, onClose }: { id: number | null; input: BillingDocumentInput; onClose: () => void }) {
  const client = useOpsClient()
  return (
    <PdfPreview
      title="Preview"
      queryKey={["billing-preview", id, input]}
      load={(signal) => {
        const strict = billingDocumentInputSchema.safeParse(input)
        const document = strict.success ? strict.data : billingDocumentInputSchema.parse(previewable(input))
        return client.billingDocuments.preview({ id: id ?? undefined, document }, signal)
      }}
      onClose={onClose}
    />
  )
}

/** A PDF the API makes, full screen. Mounted only while open. */
export function PdfPreview({ title, queryKey, load, onClose }: { title: string; queryKey: QueryKey; load: (signal: AbortSignal) => Promise<Blob>; onClose: () => void }) {
  const ui = useUi()
  const query = useQuery({
    queryKey,
    queryFn: async ({ signal }) => {
      const base64 = await blobToBase64(await load(signal))
      if (!isPdfBase64(base64)) throw new Error("The server didn't return a PDF. Try again in a moment.")
      return base64
    },
    // One look at one draft: never kept, and never written to the phone.
    gcTime: 0,
    retry: false,
  })
  return (
    <Modal visible animationType="slide" onRequestClose={onClose}>
      <View style={{ flex: 1, backgroundColor: ui.ground }} accessibilityViewIsModal>
        <StackHeader title={title} close onBack={onClose} />
        {query.data ? (
          <PdfView base64={query.data} />
        ) : query.error ? (
          <View style={{ padding: 20 }}>
            <LoadError message={formatOpsError(query.error, API_URL)} onRetry={() => void query.refetch()} />
          </View>
        ) : (
          <ActivityIndicator style={{ flex: 1 }} color={ui.muted} accessibilityLabel="Loading the preview" />
        )}
      </View>
    </Modal>
  )
}
