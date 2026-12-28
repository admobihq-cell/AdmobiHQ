/** Vercel refuses request bodies over 4.5 MB, before any of our own size checks run. */
const MAX_UPLOAD_BYTES = 4 * 1024 * 1024
const MAX_EDGE_PX = 2400

/**
 * Makes a photo small enough to upload: phone cameras easily pass the limit. Files already
 * under it are returned untouched. One the browser can't shrink is refused here, in words a person can use.
 */
export async function shrinkImage(file: File): Promise<File> {
  if (file.size <= MAX_UPLOAD_BYTES || !file.type.startsWith("image/")) return file
  try {
    const bitmap = await createImageBitmap(file)
    const scale = Math.min(1, MAX_EDGE_PX / Math.max(bitmap.width, bitmap.height))
    const canvas = document.createElement("canvas")
    canvas.width = Math.round(bitmap.width * scale)
    canvas.height = Math.round(bitmap.height * scale)
    const context = canvas.getContext("2d")!
    // JPEG has no transparency: without this, clear areas of a PNG turn black.
    context.fillStyle = "#fff"
    context.fillRect(0, 0, canvas.width, canvas.height)
    context.drawImage(bitmap, 0, 0, canvas.width, canvas.height)
    bitmap.close()
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/jpeg", 0.85))
    if (!blob) throw new Error("No image")
    return new File([blob], file.name.replace(/\.[^.]+$/, "") + ".jpg", { type: "image/jpeg" })
  } catch {
    throw new Error("This photo is too large to send. Choose one under 4 MB.")
  }
}
