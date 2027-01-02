import { useAuth } from "@clerk/expo"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { useRouter } from "expo-router"
import { useState } from "react"
import { Alert, Pressable, View } from "react-native"
import {
  Button,
  Card,
  CardHeader,
  Divided,
  Icon,
  LoadError,
  Row,
  Screen,
  SkeletonRows,
  Text,
  radii,
  type,
  useUi,
} from "@workspace/mobile-ui"
import {
  DRIVER_EXPORT_SECTIONS,
  DRIVER_EXPORT_SECTION_INFO,
  exportFileName,
  formatDateTime,
  type DriverExportSection,
  type DataExportHistoryItem,
} from "@workspace/ops-contracts"

import { SosWhileRestricted } from "@/components/account-gate"
import { IdentityCheckCancelled, useIdentityCheck } from "@/components/settings/identity-check"
import { TypeDeleteSheet } from "@/components/settings/type-delete-sheet"
import { useTokenGetter } from "@/lib/auth/use-token-getter"
import { authedFetch } from "@/lib/driver-profile"
import { downloadFile } from "@/lib/share-file"

const HISTORY_KEY = ["driver-data-export-history"]

/** Your rights over your data: a copy of it, what's in the copy, and how to correct or delete it. */
export default function YourDataScreen() {
  const ui = useUi()
  const router = useRouter()
  const queryClient = useQueryClient()
  const getToken = useTokenGetter()
  const { confirm, sheet } = useIdentityCheck()
  const { signOut } = useAuth()
  const [deleting, setDeleting] = useState(false)
  const [off, setOff] = useState<DriverExportSection[]>([])

  const history = useQuery({
    queryKey: HISTORY_KEY,
    queryFn: async (): Promise<DataExportHistoryItem[]> =>
      (await authedFetch(getToken, "/v1/driver/privacy/exports")).json(),
  })
  const chosen = DRIVER_EXPORT_SECTIONS.filter((s) => !off.includes(s))

  const download = useMutation({
    mutationFn: async () =>
      downloadFile(
        await confirm(),
        `/v1/driver/privacy/export?sections=${chosen.join(",")}`,
        exportFileName("admobi data export", null, "pdf"),
      ),
    onSettled: () => queryClient.invalidateQueries({ queryKey: HISTORY_KEY }),
  })

  // Through the API, not Clerk: it checks no payout is on its way and removes our own records first.
  const deleteAccount = useMutation({
    mutationFn: async () => {
      await authedFetch(await confirm(), "/v1/driver/privacy/account", { method: "DELETE" })
    },
    // The sign-in no longer exists, so ending the session can fail; it's gone either way.
    onSuccess: () => signOut().catch(() => {}),
    onError: (err: Error) => {
      if (!(err instanceof IdentityCheckCancelled)) Alert.alert("Couldn't delete your account", err.message)
    },
  })
  const ask = (subject: string) =>
    router.push({ pathname: "/settings/support/new", params: { category: "privacy", subject } })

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
        <SosWhileRestricted />
        <Text style={{ ...type.body, color: ui.muted }}>
          Get a copy of the personal data we hold about you. We&apos;ll check it&apos;s you first.{" "}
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
              onPress: () => setOff(off.length > 0 ? [] : [...DRIVER_EXPORT_SECTIONS]),
            }}
          />
          <Divided>
            {DRIVER_EXPORT_SECTIONS.map((section) => {
              const info = DRIVER_EXPORT_SECTION_INFO[section]
              const on = !off.includes(section)
              return (
                <Pressable
                  key={section}
                  onPress={() => setOff((prev) => (prev.includes(section) ? prev.filter((s) => s !== section) : [...prev, section]))}
                  accessibilityRole="checkbox"
                  accessibilityState={{ checked: on }}
                  style={({ pressed }) => ({
                    flexDirection: "row",
                    alignItems: "center",
                    gap: 12,
                    minHeight: 56,
                    paddingHorizontal: 14,
                    paddingVertical: 10,
                    opacity: pressed ? 0.8 : 1,
                  })}
                >
                  <View style={{ flex: 1, gap: 1 }}>
                    <Text style={type.row}>{info.label}</Text>
                    <Text style={{ ...type.meta, color: ui.muted }}>{info.description}</Text>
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
            <SkeletonRows count={1} />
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
                  detail={`By ${item.by ?? "you"} · ${item.sections.length ? item.sections.join(", ") : "Everything"}`}
                />
              ))}
            </Divided>
          )}
        </Card>
        <Text style={{ ...type.meta, color: ui.muted }}>
          Only you can download your data. If you don&apos;t recognize a download, contact support straight away.
        </Text>

        <Card>
          <Text style={type.card}>Correct your data</Text>
          <Text style={{ ...type.body, color: ui.muted }}>
            Something wrong or out of date? Tell us, and we&apos;ll put it right. You can also ask us to delete only part of it.
          </Text>
          <Button kind="secondary" size="medium" label="Ask for a correction" onPress={() => ask("Data correction request")} />
          <Button kind="secondary" size="medium" label="Ask us to delete data" onPress={() => ask("Data deletion request")} />
        </Card>

        <Card>
          <Text style={type.card}>Delete your account</Text>
          <Text style={{ ...type.body, color: ui.muted }}>
            Deletes your documents, ID number, payout details and sign-in for good. Payout records are kept for 5 years, as Kenyan
            tax law requires, and safety incidents are kept for claims until their scheduled deletion.
          </Text>
          <Button
            sends
            kind="danger"
            size="medium"
            label="Delete account"
            loading={deleteAccount.isPending}
            onPress={() => setDeleting(true)}
          />
        </Card>
      </Screen>
      {deleting ? (
        <TypeDeleteSheet
          title="Delete your driver account?"
          label="Delete account"
          detail="Your documents, ID number, payout details and sign-in are deleted for good. This can't be undone, and you'd have to apply again to drive with Admobi."
          onClose={() => setDeleting(false)}
          onConfirm={() => {
            setDeleting(false)
            deleteAccount.mutate()
          }}
        />
      ) : null}
      {sheet}
    </>
  )
}
