import { auditFromOpsUser } from "@/lib/audit"
import { jsonError, parseId, requireOpsPermissionAccess } from "@/lib/api-utils"
import { bookingChanged } from "@/lib/bookings/booking-http"
import { loadOpsBooking } from "@/lib/bookings/booking-links"
import { attachDirectUpload } from "@/lib/campaigns/attach-creative"
import { MAX_CREATIVES_PER_CAMPAIGN } from "@/lib/campaigns/campaign-creative-storage"
import { EDITABLE_STATUSES } from "@/lib/campaigns/campaign-store"

type Params = { params: Promise<{ id: string }> }

/** Add artwork the customer sent to ops. Same size and type rules as the advertiser app. */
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

  const response = await attachDirectUpload(await req.json().catch(() => null), booking, {
    orgId: booking.org_id,
    userId: null,
    label: access.email,
    audit: (event) => auditFromOpsUser(access, { ...event, org_id: booking.org_id }),
  })
  if (response.ok) await bookingChanged(id, access)
  return response
}
