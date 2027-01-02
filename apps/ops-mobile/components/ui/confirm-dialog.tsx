import { Button, Sheet, Text, type as typeScale, useUi } from "@workspace/mobile-ui"

/** Asks before something that can't be undone. */
export function ConfirmDialog({
  visible,
  title,
  message,
  confirmLabel = "Confirm",
  cancelLabel = "Cancel",
  destructive = false,
  sends = false,
  onConfirm,
  onCancel,
}: {
  visible: boolean
  title: string
  message?: string
  confirmLabel?: string
  cancelLabel?: string
  destructive?: boolean
  /** As on `Button`. */
  sends?: boolean
  onConfirm: () => void
  onCancel: () => void
}) {
  const ui = useUi()
  return (
    <Sheet
      visible={visible}
      onClose={onCancel}
      title={title}
      footer={
        <>
          <Button label={confirmLabel} kind={destructive ? "danger" : "primary"} sends={sends} onPress={onConfirm} />
          <Button label={cancelLabel} kind="text" onPress={onCancel} />
        </>
      }
    >
      {message ? <Text style={{ ...typeScale.body, color: ui.muted }}>{message}</Text> : null}
    </Sheet>
  )
}
