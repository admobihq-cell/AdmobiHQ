import { Stack, useLocalSearchParams, useRouter } from "expo-router"
import { Button, Card, EmptyState, LegalView, Screen } from "@workspace/mobile-ui"
import { LEGAL_DOCUMENTS, legalTextParts } from "@workspace/ops-contracts/legal"
import * as WebBrowser from "expo-web-browser"

import { legalWebUrl } from "@/lib/legal-urls"

/** `/legal/privacy` and `/legal/terms`. Open to anyone, since you read them before signing up. */
export default function LegalScreen() {
  const router = useRouter()
  const { doc } = useLocalSearchParams<{ doc: string }>()
  const document = LEGAL_DOCUMENTS.find((d) => d.slug === doc)
  return (
    <Screen>
      <Stack.Screen options={{ title: document?.title ?? "Legal" }} />
      {document ? (
        <>
          <LegalView document={document} parts={legalTextParts} />
          <Button
            kind="secondary"
            size="medium"
            icon="external-link"
            label="Read on the website"
            onPress={() => void WebBrowser.openBrowserAsync(legalWebUrl(document.slug))}
          />
        </>
      ) : (
        <Card>
          <EmptyState
            icon="file-text"
            title="We don't have that document"
            action={{ label: "Read the privacy policy", onPress: () => router.replace("/legal/privacy") }}
          />
        </Card>
      )}
    </Screen>
  )
}
