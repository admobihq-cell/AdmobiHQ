import { ActivityIndicator, Image, Modal, View } from "react-native"
import { LoadError, StackHeader, useUi, EDGE } from "@workspace/mobile-ui"
import { useSafeAreaInsets } from "react-native-safe-area-context"

import { useDocumentPreview } from "@/lib/driver-documents"

/** An uploaded document, full screen. The picture stays in memory: never saved on the phone. */
export function DocumentViewer({ id, title, onClose }: { id: number; title: string; onClose: () => void }) {
  const ui = useUi()
  const insets = useSafeAreaInsets()
  const preview = useDocumentPreview(id)
  return (
    <Modal visible animationType="fade" onRequestClose={onClose}>
      <View style={{ flex: 1, backgroundColor: ui.ground, paddingBottom: insets.bottom }}>
        <StackHeader close title={title} onBack={onClose} />
        <View style={{ flex: 1, justifyContent: "center", padding: EDGE }}>
          {preview.data ? (
            <Image
              source={{ uri: preview.data }}
              style={{ flex: 1 }}
              resizeMode="contain"
              accessibilityLabel={`Your ${title}`}
              accessibilityIgnoresInvertColors
            />
          ) : preview.isFetching ? (
            <ActivityIndicator color={ui.muted} accessibilityLabel="Loading your document" />
          ) : (
            <LoadError message="We couldn't open this document. Check your connection and try again." onRetry={() => void preview.refetch()} />
          )}
        </View>
      </View>
    </Modal>
  )
}
