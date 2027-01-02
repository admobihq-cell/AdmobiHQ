import { useMutation, useQueryClient } from "@tanstack/react-query"
import { useRouter } from "expo-router"
import { useState } from "react"
import { Card, EmptyState, LoadError, Screen, SkeletonFields, Text, type, useUi, BlockableButton } from "@workspace/mobile-ui"
import { orgCan, type AdvertiserOrgDto } from "@workspace/ops-contracts"

import { OrgNotice } from "@/components/account-gate"
import { Field } from "@/components/ui/field"
import { useTokenGetter } from "@/lib/auth/use-token-getter"
import { updateOrg } from "@/lib/org-client"
import { ORG_QUERY_KEY, useOrg } from "@/lib/use-org"

/** Printed on receipts and invoices. They belong to the company, not to whoever is admin today. */
function BillingForm({ org }: { org: AdvertiserOrgDto }) {
  const ui = useUi()
  const router = useRouter()
  const getToken = useTokenGetter()
  const queryClient = useQueryClient()
  const [email, setEmail] = useState(org.billingEmail ?? "")
  const [pin, setPin] = useState(org.taxPin ?? "")
  const canWrite = orgCan(org, "billing:write")
  const changed = email.trim() !== (org.billingEmail ?? "") || pin.trim() !== (org.taxPin ?? "")

  const save = useMutation({
    mutationFn: () => updateOrg(getToken, { billingEmail: email.trim() || null, taxPin: pin.trim() || null }),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ORG_QUERY_KEY })
      router.back()
    },
  })

  return (
    <Screen
      footer={
        canWrite ? (
          <BlockableButton sends label="Save" disabled={!changed} loading={save.isPending} onPress={() => save.mutate()} style={{ flex: 1 }} />
        ) : undefined
      }
    >
      <OrgNotice />
      <Text style={{ ...type.body, color: ui.muted }}>
        Where invoices go, and the KRA PIN they&apos;re issued against.
        {canWrite ? "" : " Your role can see these but not change them."}
      </Text>
      <Field
        label="Billing email"
        value={email}
        onChangeText={setEmail}
        editable={canWrite}
        placeholder="finance@company.co.ke"
        keyboardType="email-address"
        autoCapitalize="none"
        autoCorrect={false}
      />
      <Field
        label="KRA PIN"
        value={pin}
        onChangeText={(v) => setPin(v.toUpperCase())}
        editable={canWrite}
        placeholder="P051234567M"
        autoCapitalize="characters"
        autoCorrect={false}
      />
      {save.error ? <LoadError message={save.error.message} /> : null}
    </Screen>
  )
}

export default function BillingDetailsScreen() {
  const query = useOrg()
  if (query.data && orgCan(query.data, "billing:read")) return <BillingForm org={query.data} />
  return (
    <Screen>
      {query.isPending ? (
        <SkeletonFields />
      ) : query.isError ? (
        <LoadError message={query.error.message} onRetry={() => void query.refetch()} />
      ) : (
        <Card>
          <EmptyState icon="lock" title="No billing access" detail="Ask your account owner for billing access." />
        </Card>
      )}
    </Screen>
  )
}
