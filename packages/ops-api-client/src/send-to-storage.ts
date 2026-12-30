import type { MediaUploadTicketDto } from "@workspace/ops-contracts"

/**
 * Sends a file straight to storage with a ticket signed by the API. Vercel
 * refuses a function request body over 4.5MB, and the browser reports that
 * refusal as a CORS error. Register the result with the API afterwards; the
 * API checks the stored file, not anything sent from here.
 */
export async function sendToStorage(ticket: MediaUploadTicketDto, file: File) {
  const form = new FormData()
  for (const [key, value] of Object.entries(ticket.fields)) form.append(key, value)
  // Content-Type is deliberately unset: the browser must add the multipart
  // boundary, and setting it by hand produces a body the server can't parse.
  form.append("file", file)
  const stored = await fetch(ticket.uploadUrl, { method: "POST", body: form }).catch(() => null)
  if (!stored?.ok) {
    const body = (await stored?.json().catch(() => null)) as { error?: { message?: string } } | null
    throw new Error(
      body?.error?.message
        ? `Upload failed: ${body.error.message}`
        : "Upload failed — check your connection and try again",
    )
  }
  return { uploadId: ticket.uploadId, resourceType: ticket.resourceType, filename: file.name }
}
