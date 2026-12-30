import type { Metadata } from "next"

import { BookingPage } from "@/components/booking/booking-page"

export const metadata: Metadata = { title: "Your booking", referrer: "no-referrer" }

type Props = { params: Promise<{ token: string }>; searchParams: Promise<{ reference?: string | string[] }> }

/** Paystack sends them back here with ?reference= for the payment they just made. */
export default async function Page({ params, searchParams }: Props) {
  const { reference } = await searchParams
  return <BookingPage token={(await params).token} reference={typeof reference === "string" ? reference : null} />
}
