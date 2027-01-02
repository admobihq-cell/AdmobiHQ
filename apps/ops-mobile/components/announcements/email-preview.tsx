import { IconButton, Text, type as typeScale, useUi } from "@workspace/mobile-ui"
import { Modal, View } from "react-native"
import { useSafeAreaInsets } from "react-native-safe-area-context"
import { WebView } from "react-native-webview"

/** The whole email as people receive it, filling the screen. Nothing in it runs and its links go nowhere. */
export function EmailPreview({ subject, html, onClose }: { subject: string; html: string; onClose: () => void }) {
  const ui = useUi()
  const insets = useSafeAreaInsets()
  return (
    <Modal visible animationType="slide" onRequestClose={onClose} statusBarTranslucent>
      <View style={{ flex: 1, backgroundColor: ui.ground, paddingTop: insets.top, paddingBottom: insets.bottom }} accessibilityViewIsModal>
        <View style={{ flexDirection: "row", alignItems: "center", gap: 12, paddingHorizontal: 20, paddingVertical: 12 }}>
          <Text style={{ ...typeScale.card, flex: 1 }} accessibilityRole="header" numberOfLines={2}>
            {subject}
          </Text>
          <IconButton icon="x" label="Close" size={44} onPress={onClose} />
        </View>
        <WebView
          // Lets only the email itself load; a tapped link stays here.
          onShouldStartLoadWithRequest={({ url }) => url.startsWith("about:") || url.startsWith("data:")}
          originWhitelist={["*"]}
          source={{ html }}
          javaScriptEnabled={false}
          style={{ flex: 1, backgroundColor: "#FFFFFF" }}
        />
      </View>
    </Modal>
  )
}
