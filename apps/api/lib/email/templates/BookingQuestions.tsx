import * as React from "react"
import { Link } from "react-email"

import { emailStyles } from "@workspace/email"

/** The campaign ops booked for someone with no account. */
export type BookingRef = { id: number; name?: string }

/** How a booking customer gets help, with what support needs to find their campaign. */
export const bookingQuestions = (booking?: BookingRef) =>
  booking ? (
    <>
      Questions or a problem? Reply to this email, or{" "}
      <Link href="https://admobihq.com/help/contact" style={emailStyles.link}>
        send a support request
      </Link>{" "}
      with {booking.name ? `your campaign ID (${booking.id}) or its name (${booking.name})` : `your campaign ID (${booking.id})`}.
    </>
  ) : undefined
