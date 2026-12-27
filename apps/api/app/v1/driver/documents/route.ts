import { NextResponse } from "next/server"

import { driverDocumentTypeSchema } from "@workspace/ops-contracts"

import { auditFromDriverUser } from "@/lib/audit"
import { jsonError, requireDriverAccess } from "@/lib/api-utils"
import {
  ALLOWED_DOCUMENT_TYPES,
  MAX_DOCUMENT_BYTES,
  buildDriverDocumentPublicId,
  destroyDriverDocument,
  uploadDriverDocument,
} from "@/lib/driver/driver-document-storage"
import { toDriverDocumentDto } from "@/lib/driver/driver-profile-dto"
import { EDITABLE_STATUSES, PROFILE_LOCKED, getOrCreateDriverProfile, whileProfileEditable } from "@/lib/driver/driver-profile-store"

export async function POST(req: Request) {
  const auth = await requireDriverAccess()
  if (auth.error) return auth.error

  const form = await req.formData().catch(() => null)
  const file = form?.get("file")
  const typeParsed = driverDocumentTypeSchema.safeParse(form?.get("type"))

  if (!(file instanceof File)) {
    return jsonError("Missing file", 400)
  }
  if (!typeParsed.success) {
    return jsonError("Invalid or missing document type", 400)
  }
  if (!ALLOWED_DOCUMENT_TYPES.has(file.type)) {
    return jsonError("Document must be JPEG, PNG, or WebP", 400)
  }
  if (file.size > MAX_DOCUMENT_BYTES) {
    return jsonError("Document must be under 8MB", 400)
  }

  const type = typeParsed.data
  const profile = await getOrCreateDriverProfile(auth.access.userId)
  if (!EDITABLE_STATUSES.has(profile.status)) {
    return jsonError(`Documents can't be uploaded while status is "${profile.status}"`, 409)
  }

  const publicId = buildDriverDocumentPublicId(profile.id, type, crypto.randomUUID())
  const uploaded = await uploadDriverDocument(file, publicId)

  const saved = await whileProfileEditable(profile.id, async (tx) => {
    // Read under the lock: two uploads of one type at once must still leave one document.
    const replaced = await tx.driverDocument.findMany({ where: { profile_id: profile.id, type } })
    await tx.driverDocument.deleteMany({ where: { id: { in: replaced.map((doc) => doc.id) } } })
    const created = await tx.driverDocument.create({
      data: {
        profile_id: profile.id,
        type,
        cloudinary_public_id: uploaded.publicId,
        content_type: uploaded.contentType,
        size_bytes: uploaded.sizeBytes,
        original_filename: file.name || null,
      },
    })
    return { created, replaced }
  })
  if (!saved) {
    await destroyDriverDocument(uploaded.publicId)
    return jsonError(PROFILE_LOCKED, 409)
  }
  const { created, replaced } = saved

  for (const doc of replaced) await destroyDriverDocument(doc.cloudinary_public_id)

  await auditFromDriverUser(auth.access.userId, {
    action: replaced.length ? "update" : "create",
    entity_type: "driver_document",
    entity_id: created.id,
    summary: `Driver profile #${profile.id} ${replaced.length ? "replaced" : "uploaded"} "${type}" document`,
  })

  return NextResponse.json(toDriverDocumentDto(created), { status: 201 })
}
