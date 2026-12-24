import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { useRouter } from "expo-router"
import { useState } from "react"
import { Pressable, View } from "react-native"
import {
  Button,
  Card,
  CardHeader,
  Divided,
  Icon,
  LoadError,
  Row,
  Screen,
  Text,
  radii,
  type,
  useUi,
} from "@workspace/mobile-ui"
import {
  CUSTOMER_EXPORT_SECTIONS,
  CUSTOMER_EXPORT_SECTION_INFO,
  exportFileName,
  formatDateTime,
  type CustomerExportSection,
  type DataExportHistoryItem,
} from "@workspace/ops-contracts"

import { SkeletonListRows } from "@/components/app/skeleton"
import { IdentityCheckCancelled, useIdentityCheck } from "@/components/settings/identity-check"
import { useTokenGetter } from "@/lib/auth/use-token-getter"
import { authedFetch, downloadFile } from "@/lib/campaigns-client"
import { useOrgPermissions } from "@/lib/use-org"

const HISTORY_KEY = ["customer-data-export-history"]

/** Your rights over your data: a copy of it, what's in the copy, and how to correct or delete it. */
export default function YourDataScreen() {
  const ui = useUi()
  const router = useRouter()
  const queryClient = useQueryClient()
  const getToken = useTokenGetter()
  const { can, isLoading } = useOrgPermissions()
  const { confirm, sheet } = useIdentityCheck()
  const [off, setOff] = useState<CustomerExportSection[]>([])

  const history = useQuery({
    queryKey: HISTORY_KEY,
    queryFn: async (): Promise<DataExportHistoryItem[]> =>
      (await authedFetch(getToken, "/v1/customer/privacy/exports")).json(),
  })
  const allowed = (section: CustomerExportSection) => {
    const permission = CUSTOMER_EXPORT_SECTION_INFO[section].permission
    return !permission || (!isLoading && can(permission))
  }
  const chosen = CUSTOMER_EXPORT_SECTIONS.filter((s) => allowed(s) && !off.includes(s))

  const download = useMutation({
    mutationFn: async () =>
      downloadFile(
        await confirm(),
        `/v1/customer/privacy/export?sections=${chosen.join(",")}`,
        exportFileName("admobi data export", null, "pdf"),
      ),
    onSettled: () => queryClient.invalidateQueries({ queryKey: HISTORY_KEY }),
  })

  return (
    <>
      <Screen
        footer={
          <Button
            icon="download"
            label={chosen.length === 0 ? "Pick at least one" : "Download as PDF"}
            disabled={chosen.length === 0}
            loading={download.isPending}
            onPress={() => download.mutate()}
            style={{ flex: 1 }}
          />
        }
      >
        <Text style={{ ...type.body, color: ui.muted }}>
          Get a copy of the personal data we hold about you. We&apos;ll email you a code first, to check it&apos;s you.{" "}
          <Text accessibilityRole="link" style={{ ...type.body, fontWeight: "600" }} onPress={() => router.push("/legal/privacy")}>
            Read the privacy policy
          </Text>
        </Text>

        {download.error && !(download.error instanceof IdentityCheckCancelled) ? (
          <LoadError message={download.error.message} />
        ) : null}

        <Card flush>
          <CardHeader
            title="What to include"
            action={{
              label: off.length > 0 ? "Select all" : "Clear all",
              onPress: () => setOff(off.length > 0 ? [] : [...CUSTOMER_EXPORT_SECTIONS]),
            }}
          />
          <Divided>
            {CUSTOMER_EXPORT_SECTIONS.map((section) => {
              const info = CUSTOMER_EXPORT_SECTION_INFO[section]
              const ok = allowed(section)
              const on = ok && !off.includes(section)
              return (
                <Pressable
                  key={section}
                  disabled={!ok}
                  onPress={() => setOff((prev) => (prev.includes(section) ? prev.filter((s) => s !== section) : [...prev, section]))}
                  accessibilityRole="checkbox"
                  accessibilityState={{ checked: on, disabled: !ok }}
                  style={({ pressed }) => ({
                    flexDirection: "row",
                    alignItems: "center",
                    gap: 12,
                    minHeight: 56,
                    paddingHorizontal: 14,
                    paddingVertical: 10,
                    opacity: ok ? (pressed ? 0.8 : 1) : 0.5,
                  })}
                >
                  <View style={{ flex: 1, gap: 1 }}>
                    <Text style={type.row}>{info.label}</Text>
                    <Text style={{ ...type.meta, color: ui.muted }}>
                      {ok || isLoading ? info.description : "Your role can't see this. Ask an admin for a copy."}
                    </Text>
                  </View>
                  <View
                    style={{
                      width: 26,
                      height: 26,
                      borderRadius: radii.tile,
                      borderWidth: 1.5,
                      alignItems: "center",
                      justifyContent: "center",
                      borderColor: on ? ui.ink : ui.border,
                      backgroundColor: on ? ui.ink : undefined,
                    }}
                  >
                    {on ? <Icon name="check" size={16} color={ui.onInk} /> : null}
                  </View>
                </Pressable>
              )
            })}
          </Divided>
        </Card>

        <Card flush>
          <CardHeader title="Your last downloads" />
          {history.isPending ? (
            <SkeletonListRows count={1} />
          ) : history.isError ? (
            <LoadError message="We couldn't load your downloads." onRetry={() => void history.refetch()} />
          ) : history.data.length === 0 ? (
            <Row icon="clock" title="None yet" />
          ) : (
            <Divided inset={66}>
              {history.data.map((item) => (
                <Row
                  key={item.id}
                  icon="file-text"
                  title={formatDateTime(item.at)}
                  detail={`By ${item.by ?? "you"} · ${item.sections.length ? item.sections.join(", ") : "all sections"}`}
                />
              ))}
            </Divided>
          )}
        </Card>
        <Text style={{ ...type.meta, color: ui.muted }}>
          Only you can download your data. If you don&apos;t recognize a download, contact support straight away.
        </Text>

        <Card>
          <Text style={type.card}>Correct or delete your data</Text>
          <Text style={{ ...type.body, color: ui.muted }}>
            Change your name or delete your account in your profile. Campaigns and billing stay with your organization, and
            billing records are kept for 5 years, as Kenyan tax law requires.
          </Text>
          <Button kind="secondary" size="medium" label="Open your profile" onPress={() => router.push("/settings/account")} />
          <Button
            kind="secondary"
            size="medium"
            label="Ask us to delete data"
            onPress={() =>
              router.push({
                pathname: "/settings/support/new",
                params: { category: "privacy", subject: "Data deletion request" },
              })
            }
          />
        </Card>
      </Screen>
      {sheet}
    </>
  )
}
