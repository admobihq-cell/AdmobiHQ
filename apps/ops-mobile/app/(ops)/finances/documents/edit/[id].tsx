import { useQuery } from "@tanstack/react-query"
import { LoadError, Screen } from "@workspace/mobile-ui"
import { blankBillingDocument, nairobiDay, toBillingInput } from "@workspace/ops-contracts"
import { useLocalSearchParams } from "expo-router"

import { SkeletonFormRecord } from "@/components/app/skeleton"
import { DocumentForm } from "@/components/billing/document-form"
import { billingKeys } from "@/components/finances/documents-tab"
import { formatOpsError } from "@/lib/format-error"
import { API_URL, useOpsClient } from "@/lib/ops-client"
import { usePageHeader } from "@/lib/page-header"

/** Writes a quote or invoice (`/new`), or changes a draft. A sent one can't be edited. */
export default function DocumentEditScreen() {
  const param = useLocalSearchParams<{ id: string }>().id
  const id = param === "new" ? null : Number(param)
  const client = useOpsClient()
  const options = useQuery({ queryKey: billingKeys.options, queryFn: () => client.billingDocuments.options() })
  const doc = useQuery({ queryKey: billingKeys.one(id ?? 0), queryFn: () => client.billingDocuments.get(id!), enabled: id !== null && id > 0 })
  usePageHeader(id === null ? "New document" : `Edit ${doc.data?.number ?? ""}`.trim())

  const error = options.error ?? doc.error
  if (options.data && (id === null || doc.data)) {
    if (doc.data && doc.data.status !== "draft") {
      return (
        <Screen>
          <LoadError message="This has been sent, so it can't be edited. Void it and write a new one." />
        </Screen>
      )
    }
    return (
      <DocumentForm
        key={id ?? "new"}
        id={id}
        options={options.data}
        initial={doc.data ? toBillingInput(doc.data) : blankBillingDocument(options.data, nairobiDay(new Date()))}
      />
    )
  }
  if (!error) return <SkeletonFormRecord />
  return (
    <Screen>
      <LoadError
        message={formatOpsError(error, API_URL)}
        onRetry={() => {
          if (options.error) void options.refetch()
          if (doc.error) void doc.refetch()
        }}
      />
    </Screen>
  )
}
