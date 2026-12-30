import { redirect } from "next/navigation"

import { parseId } from "@workspace/ops-contracts"
import { NewBooking } from "@/components/bookings/new-booking"
import { requireOpsPermission } from "@/lib/auth"

export const metadata = { title: "Book for a customer" }

export default async function BookForCustomerPage({ searchParams }: { searchParams: Promise<{ lead?: string }> }) {
  try {
    await requireOpsPermission("campaigns")
  } catch {
    redirect("/overview")
  }
  return <NewBooking leadId={parseId((await searchParams).lead ?? "")} />
}
