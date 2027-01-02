import { auditFromOpsUser } from "@/lib/audit"
import { jsonError, parseId, requireOpsPermissionAccess } from "@/lib/api-utils"
import { bookingChanged } from "@/lib/bookings/booking-http"
import { loadOpsBooking } from "@/lib/bookings/booking-links"
import { attachDirectUpload, type CreativeActor } from "@/lib/campaigns/attach-creative"
import { MAX_CREATIVES_PER_CAMPAIGN } from "@/lib/campaigns/campaign-creative-storage"
import { EDITABLE_STATUSES } from "@/lib/campaigns/campaign-store"
import { attachOpsMedia } from "@/lib/ops-media/booking-copy"

type Params = { params: Promise<{ id: string }> }

/** Add artwork the customer sent to ops, or a copy of a file in the ops Media Manager (`{ opsMediaId }`). Same size and
 * type rules as the advertiser app. */
export async function POST(req: Request, { params }: Params) {
  const auth = await requireOpsPermissionAccess("campaigns")
  if (auth.error) return auth.error
  const { access } = auth

  const id = parseId((await params).id)
  if (!id) return jsonError("Invalid id", 400)
  const booking = await loadOpsBooking(id)
  if (!booking) return jsonError("Not found", 404)
  if (!EDITABLE_STATUSES.has(booking.status)) return jsonError("Artwork can't change while it's in review or approved", 409)
  if (booking.creatives.length >= MAX_CREATIVES_PER_CAMPAIGN) {
    return jsonError(`A campaign can hold at most ${MAX_CREATIVES_PER_CAMPAIGN} creatives`, 400)
  }

  const body: unknown = await req.json().catch(() => null)
  const actor: CreativeActor = {
    orgId: booking.org_id,
    userId: null,
    label: access.email,
    audit: (event) => auditFromOpsUser(access, { ...event, org_id: booking.org_id }),
  }
  const fromMedia = typeof body === "object" && body !== null && "opsMediaId" in body
  const response = fromMedia ? await attachOpsMedia(body, booking, actor) : await attachDirectUpload(body, booking, actor)
  if (response.ok) await bookingChanged(id, access)
  return response
}
